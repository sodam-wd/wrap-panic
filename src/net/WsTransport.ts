// WebSocket transport to the Cloudflare Worker / Room Durable Object (multiplayer).
// - join (token on reconnect, kept in sessionStorage per room)
// - exponential backoff reconnect
// - action ops batched ~150ms (ActionBatcher)
import { LIMITS } from '@shared/constants';
import type { ClientMsg, ServerMsg, Transport, TransportStatus } from '@shared/protocol';
import { ActionBatcher } from './batcher';
import { backoffDelay, MAX_RECONNECT_ATTEMPTS, roomsUrl, wsUrl } from './config';
import { clearSession, loadSession, saveSession } from './prefs';

/** Errors after which reconnecting is pointless. */
const HEARTBEAT_MS = 20_000;
const HEARTBEAT_DEAD_MS = 45_000;
const FATAL_JOIN_ERRORS = new Set(['not_found', 'room_full', 'in_progress']);

export class WsTransport implements Transport {
  private ws: WebSocket | null = null;
  private msgCbs = new Set<(m: ServerMsg) => void>();
  private statusCbs = new Set<(s: TransportStatus) => void>();
  private status: TransportStatus = 'connecting';
  private attempt = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private closedByUser = false;
  private joined = false;
  private batcher: ActionBatcher;
  private queue: string[] = [];
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private lastRx = 0;

  constructor(
    private readonly base: string,
    readonly code: string,
    private nickname: string,
  ) {
    this.batcher = new ActionBatcher((m) => this.raw(m));
    this.connect();
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.onOnline);
    }
  }

  private onOnline = () => {
    if (this.status === 'reconnecting' || this.status === 'error') {
      this.attempt = 0;
      if (this.retryTimer) clearTimeout(this.retryTimer);
      this.retryTimer = null;
      this.connect();
    }
  };

  private setStatus(s: TransportStatus) {
    if (this.status === s) return;
    this.status = s;
    for (const cb of this.statusCbs) cb(s);
  }

  private connect() {
    if (this.closedByUser) return;
    this.setStatus(this.attempt === 0 && !this.joined ? 'connecting' : 'reconnecting');
    let ws: WebSocket;
    try {
      ws = new WebSocket(wsUrl(this.base, this.code));
    } catch {
      this.scheduleRetry();
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      this.startHeartbeat(ws);
      const session = loadSession(this.code);
      const join: ClientMsg = session
        ? { t: 'join', nickname: session.nickname || this.nickname, token: session.token }
        : { t: 'join', nickname: this.nickname };
      ws.send(JSON.stringify(join));
    };
    ws.onmessage = (ev) => {
      this.lastRx = Date.now();
      if (ev.data === 'pong') return;
      let msg: ServerMsg;
      try {
        msg = JSON.parse(typeof ev.data === 'string' ? ev.data : '') as ServerMsg;
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object' || typeof (msg as { t?: unknown }).t !== 'string') return;
      this.handleServer(msg);
    };
    let welcomed = false;
    this.onWelcome = () => (welcomed = true);
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.stopHeartbeat();
      this.ws = null;
      if (this.closedByUser) return;
      // The Worker answers 404 before the upgrade for a missing/purged room: the browser only sees a close.
      if (!welcomed) void this.checkRoomThenRetry();
      else this.scheduleRetry();
    };
    ws.onerror = () => {
      /* onclose follows */
    };
  }

  /** "ping" is answered by the DO runtime auto-response (no DO wake-up). Dead links are closed → reconnect. */
  private startHeartbeat(ws: WebSocket) {
    this.stopHeartbeat();
    this.lastRx = Date.now();
    this.heartbeat = setInterval(() => {
      if (this.ws !== ws || ws.readyState !== WebSocket.OPEN) return;
      if (Date.now() - this.lastRx > HEARTBEAT_DEAD_MS) {
        try {
          ws.close(4000, 'heartbeat timeout');
        } catch {
          /* ignore */
        }
        return;
      }
      try {
        ws.send('ping');
      } catch {
        /* ignore */
      }
    }, HEARTBEAT_MS);
  }

  private stopHeartbeat() {
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = null;
  }

  private onWelcome: () => void = () => {};

  private async checkRoomThenRetry() {
    try {
      const res = await fetch(roomsUrl(this.base, this.code));
      if (res.status === 404) {
        clearSession(this.code);
        this.emit({ t: 'error', code: 'not_found', message: '방을 찾을 수 없어요. 코드가 틀렸거나 방이 종료되었어요.' });
        if (this.joined) this.emit({ t: 'closed', reason: 'not_found' });
        this.shutdown('error');
        return;
      }
    } catch {
      /* offline: keep retrying */
    }
    if (!this.closedByUser) this.scheduleRetry();
  }

  private handleServer(msg: ServerMsg) {
    if (msg.t === 'welcome') {
      this.onWelcome();
      this.joined = true;
      this.attempt = 0;
      saveSession(this.code, { token: msg.token, nickname: this.nickname });
      this.setStatus('open');
      const q = this.queue;
      this.queue = [];
      for (const s of q) this.ws?.send(s);
    } else if (msg.t === 'error' && !this.joined && FATAL_JOIN_ERRORS.has(msg.code)) {
      // A stale token can also be rejected; drop it so a fresh join is possible next time.
      clearSession(this.code);
      this.emit(msg);
      this.shutdown('error');
      return;
    } else if (msg.t === 'closed') {
      clearSession(this.code);
      this.emit(msg);
      this.shutdown('closed');
      return;
    }
    this.emit(msg);
  }

  private emit(msg: ServerMsg) {
    for (const cb of this.msgCbs) cb(msg);
  }

  private scheduleRetry() {
    if (this.closedByUser) return;
    if (this.attempt >= MAX_RECONNECT_ATTEMPTS) {
      this.setStatus('error');
      return;
    }
    this.setStatus('reconnecting');
    const delay = backoffDelay(this.attempt++);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.connect();
    }, delay);
  }

  /** Manual retry after giving up (UI "다시 연결" button). */
  retry() {
    if (this.closedByUser) return;
    this.attempt = 0;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    if (!this.ws) this.connect();
  }

  private raw(msg: ClientMsg) {
    const s = JSON.stringify(msg);
    // Oversized non-action messages are dropped. An oversized action (one op that is too big on its own) is sent
    // anyway so the authority answers with an error and the store drops the optimistic op.
    if (s.length > LIMITS.maxMessageBytes && msg.t !== 'action') return;
    if (this.ws && this.ws.readyState === WebSocket.OPEN && this.joined) this.ws.send(s);
    else if (msg.t !== 'action' && msg.t !== 'orientation') this.queue.push(s);
    else if (msg.t === 'orientation') {
      this.queue = this.queue.filter((q) => !q.startsWith('{"t":"orientation"'));
      this.queue.push(s);
    }
  }

  send(msg: ClientMsg): void {
    if (this.closedByUser) return;
    if (msg.t === 'leave') {
      this.batcher.flush();
      this.raw(msg);
      clearSession(this.code);
      return;
    }
    this.batcher.send(msg);
  }

  onMessage(cb: (msg: ServerMsg) => void): () => void {
    this.msgCbs.add(cb);
    return () => this.msgCbs.delete(cb);
  }

  onStatus(cb: (s: TransportStatus) => void): () => void {
    this.statusCbs.add(cb);
    cb(this.status);
    return () => this.statusCbs.delete(cb);
  }

  private shutdown(final: TransportStatus) {
    this.closedByUser = true;
    this.stopHeartbeat();
    this.batcher.clear();
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    if (typeof window !== 'undefined') window.removeEventListener('online', this.onOnline);
    const ws = this.ws;
    this.ws = null;
    try {
      ws?.close(1000);
    } catch {
      /* ignore */
    }
    this.setStatus(final);
  }

  close(): void {
    if (this.closedByUser) return;
    this.batcher.flush();
    this.shutdown('closed');
  }
}
