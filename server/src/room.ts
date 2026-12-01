// Room Durable Object: one instance per room code, server-authoritative.
// Runs the shared engine (shared/engine) and relays role-filtered outputs over hibernatable WebSockets.
//
// Free-plan optimizations:
//  - WebSocket Hibernation API (ctx.acceptWebSocket): the DO is evicted from memory between messages,
//    so idle rooms are not billed for duration. The playerId is kept in the socket attachment.
//  - Heartbeat "ping" → "pong" via setWebSocketAutoResponse: answered by the runtime without waking the DO.
//  - One alarm only (ctx.storage.setAlarm) at the earliest of: engine deadline, batched persist,
//    empty-room cleanup, 24h expiry. setAlarm is skipped when unchanged.
//  - Storage writes are batched: operations (action/undo) are persisted at most every PERSIST_BATCH_MS;
//    phase/membership changes are persisted immediately. State is chunked (SQLite value size limit).
//  - Storage holds only in-progress room state for hibernation/restart recovery. deleteAll() when the
//    room is empty past the grace period or older than ROOM_MAX_AGE_MS. No permanent game records.
import { DurableObject } from 'cloudflare:workers';
import { LIMITS, ROOM_MAX_AGE_MS } from '../../shared/constants';
import { createEngine, restoreEngine, type GameEngineApi } from '../../shared/engine';
import type { EngineOutput } from '../../shared/engine/api';
import type { ClientMsg, RoomInfoResponse, ServerMsg } from '../../shared/protocol';
import type { Env } from './env';

interface Meta {
  code: string;
  createdAt: number;
  emptySince: number | null;
}
interface Attachment {
  pid: string | null;
}

const PERSIST_BATCH_MS = 3000;
/** Empty rooms are kept briefly so a page refresh / network blip can reconnect. */
const EMPTY_GRACE_MS = 2 * 60 * 1000;
/** A created room nobody joins is dropped after this. */
const UNUSED_ROOM_MS = 10 * 60 * 1000;
const CHUNK = 256 * 1024; // chars per storage value
const RATE_CAPACITY = 40; // messages burst per socket
const RATE_REFILL_PER_SEC = 20;
const BATCHED_KINDS = new Set(['action', 'undo']);
/** In judge/reveal the gifts are immutable (the bulk of the state), so small changes are batched too. */
const FROZEN_PHASES = new Set(['judge', 'reveal']);

export class RoomDO extends DurableObject<Env> {
  private meta: Meta | null = null;
  private engine: GameEngineApi | null = null;
  private chunks = 0;
  private dirty = false;
  private persistDue: number | null = null;
  private alarmAt: number | null = null;
  /** Phase at the last persist: a phase change always persists immediately. */
  private persistedPhase: string | null = null;
  private buckets = new WeakMap<WebSocket, { tokens: number; last: number; warned: number }>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    ctx.blockConcurrencyWhile(() => this.load());
  }

  // ───────────────────────── Storage ─────────────────────────
  private async load(): Promise<void> {
    const got = await this.ctx.storage.get<Meta | number>(['meta', 'state:n']);
    const meta = got.get('meta') as Meta | undefined;
    const n = (got.get('state:n') as number | undefined) ?? 0;
    if (!meta || n <= 0) return;
    const keys = Array.from({ length: n }, (_, i) => `state:${i}`);
    const parts = await this.ctx.storage.get<string>(keys);
    const serialized = keys.map((k) => parts.get(k) ?? '').join('');
    try {
      this.engine = restoreEngine(serialized);
      this.meta = meta;
      this.chunks = n;
      this.persistedPhase = this.engine.phase();
      this.alarmAt = await this.ctx.storage.getAlarm();
    } catch (err) {
      console.error('room restore failed', err);
      await this.purge('restore_failed');
    }
  }

  private async persist(): Promise<void> {
    if (!this.engine || !this.meta) return;
    const s = this.engine.serialize();
    const n = Math.max(1, Math.ceil(s.length / CHUNK));
    const entries: Record<string, unknown> = { meta: this.meta, 'state:n': n };
    for (let i = 0; i < n; i++) entries[`state:${i}`] = s.slice(i * CHUNK, (i + 1) * CHUNK);
    // put() accepts at most 128 keys per call
    const all = Object.entries(entries);
    for (let i = 0; i < all.length; i += 120) await this.ctx.storage.put(Object.fromEntries(all.slice(i, i + 120)));
    if (this.chunks > n) {
      await this.ctx.storage.delete(Array.from({ length: this.chunks - n }, (_, i) => `state:${n + i}`));
    }
    this.chunks = n;
    this.dirty = false;
    this.persistDue = null;
    this.persistedPhase = this.engine.phase();
  }

  /**
   * Close sockets and delete all room storage. `fromAlarm`: the running alarm is already consumed, so
   * deleteAlarm() must not be called there (workerd cancels the running SQLite alarm handler → internal error).
   */
  private async purge(reason: string, fromAlarm = false): Promise<void> {
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.serializeAttachment({ pid: null } satisfies Attachment);
        ws.send(JSON.stringify({ t: 'closed', reason } satisfies ServerMsg));
        ws.close(4001, reason);
      } catch {
        /* already closed */
      }
    }
    this.engine = null;
    this.meta = null;
    this.chunks = 0;
    this.dirty = false;
    this.persistDue = null;
    this.alarmAt = null;
    try {
      await this.ctx.storage.deleteAll();
      if (!fromAlarm) await this.ctx.storage.deleteAlarm();
    } catch (err) {
      console.error('room purge failed', err);
    }
  }

  private async schedule(): Promise<void> {
    if (!this.meta || !this.engine) return;
    const c: number[] = [this.meta.createdAt + ROOM_MAX_AGE_MS];
    const d = this.engine.nextDeadline();
    if (d !== null) c.push(d);
    if (this.persistDue !== null) c.push(this.persistDue);
    if (this.meta.emptySince !== null) c.push(this.meta.emptySince + EMPTY_GRACE_MS);
    const at = Math.min(...c);
    if (this.alarmAt === at) return;
    this.alarmAt = at;
    await this.ctx.storage.setAlarm(at);
  }

  /** Persist now (membership/phase changes) or batch (operations), then reschedule the alarm. */
  private async afterChange(kind: string, now: number): Promise<void> {
    if (!this.engine || !this.meta) return;
    const empty = this.engine.isEmpty();
    if (empty && this.meta.emptySince === null) this.meta.emptySince = now;
    if (!empty) this.meta.emptySince = null;
    const phase = this.engine.phase();
    const phaseChanged = phase !== this.persistedPhase;
    if (!phaseChanged && (BATCHED_KINDS.has(kind) || FROZEN_PHASES.has(phase))) {
      this.dirty = true;
      if (this.persistDue === null) this.persistDue = now + PERSIST_BATCH_MS;
    } else {
      await this.persist();
    }
    await this.schedule();
  }

  // ───────────────────────── RPC (from the Worker) ─────────────────────────
  /** Create the room if this code is unused. Returns false on collision. */
  async init(code: string): Promise<boolean> {
    if (this.meta) return false;
    const now = Date.now();
    const seed = crypto.getRandomValues(new Uint32Array(1))[0];
    this.engine = createEngine({ code, seed, now });
    // Unused rooms count as "empty" from creation: dropped after UNUSED_ROOM_MS.
    this.meta = { code, createdAt: now, emptySince: now - EMPTY_GRACE_MS + UNUSED_ROOM_MS };
    await this.persist();
    await this.schedule();
    return true;
  }

  async info(): Promise<RoomInfoResponse> {
    if (!this.engine || !this.meta) return { exists: false, phase: null, playerCount: 0, mode: null };
    const v = this.engine.viewFor('', Date.now());
    return {
      exists: true,
      phase: v.phase,
      playerCount: v.players.filter((p) => p.connected).length,
      mode: v.settings.mode,
    };
  }

  // ───────────────────────── WebSocket ─────────────────────────
  async fetch(req: Request): Promise<Response> {
    if (!this.engine || !this.meta) return new Response('room not found', { status: 404 });
    if (req.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('expected websocket', { status: 426 });
    if (this.ctx.getWebSockets().length >= LIMITS.maxPlayersPerRoom + 8) return new Response('room full', { status: 429 });
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ pid: null } satisfies Attachment);
    return new Response(null, { status: 101, webSocket: client });
  }

  private attachment(ws: WebSocket): Attachment {
    const a = ws.deserializeAttachment() as Attachment | null;
    return a && typeof a === 'object' ? a : { pid: null };
  }

  private sendTo(ws: WebSocket, msg: ServerMsg): void {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      /* socket closing */
    }
  }

  private deliver(out: EngineOutput[], origin?: WebSocket): void {
    if (out.length === 0) return;
    const byPid = new Map<string, WebSocket[]>();
    for (const ws of this.ctx.getWebSockets()) {
      const pid = this.attachment(ws).pid;
      if (pid) byPid.set(pid, [...(byPid.get(pid) ?? []), ws]);
    }
    for (const o of out) {
      if (o.to === '') {
        if (origin) this.sendTo(origin, o.msg);
        continue;
      }
      const data = JSON.stringify(o.msg);
      for (const ws of byPid.get(o.to) ?? []) {
        try {
          ws.send(data);
        } catch {
          /* socket closing */
        }
      }
    }
  }

  private allow(ws: WebSocket, now: number): boolean {
    let b = this.buckets.get(ws);
    if (!b) {
      b = { tokens: RATE_CAPACITY, last: now, warned: 0 };
      this.buckets.set(ws, b);
    }
    b.tokens = Math.min(RATE_CAPACITY, b.tokens + ((now - b.last) / 1000) * RATE_REFILL_PER_SEC);
    b.last = now;
    if (b.tokens < 1) {
      if (now - b.warned > 1000) {
        b.warned = now;
        this.sendTo(ws, { t: 'error', code: 'rate_limited', message: 'too many messages' });
      }
      return false;
    }
    b.tokens -= 1;
    return true;
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const now = Date.now();
    if (!this.engine || !this.meta) {
      this.sendTo(ws, { t: 'closed', reason: 'not_found' });
      ws.close(4004, 'not_found');
      return;
    }
    if (typeof message !== 'string') return this.sendTo(ws, { t: 'error', code: 'bad_message', message: 'text only' });
    if (message.length > LIMITS.maxMessageBytes) {
      return this.sendTo(ws, { t: 'error', code: 'bad_message', message: 'message too large' });
    }
    if (!this.allow(ws, now)) return;
    let msg: ClientMsg;
    try {
      msg = JSON.parse(message) as ClientMsg;
    } catch {
      return this.sendTo(ws, { t: 'error', code: 'bad_message', message: 'invalid json' });
    }
    if (typeof msg !== 'object' || msg === null || Array.isArray(msg) || typeof msg.t !== 'string') {
      return this.sendTo(ws, { t: 'error', code: 'bad_message', message: 'invalid message' });
    }

    const att = this.attachment(ws);
    try {
      if (!att.pid) {
        if (msg.t !== 'join') return this.sendTo(ws, { t: 'error', code: 'bad_message', message: 'join first' });
        const { playerId, out } = this.engine.join(msg, now);
        if (playerId) {
          // A reconnect replaces any older socket of the same player (detach first so its close is ignored).
          for (const other of this.ctx.getWebSockets()) {
            if (other !== ws && this.attachment(other).pid === playerId) {
              other.serializeAttachment({ pid: null } satisfies Attachment);
              try {
                other.close(4000, 'replaced');
              } catch {
                /* ignore */
              }
            }
          }
          ws.serializeAttachment({ pid: playerId } satisfies Attachment);
        }
        this.deliver(out, ws);
        if (!playerId) ws.close(4003, 'rejected');
        await this.afterChange('join', now);
        return;
      }
      if (msg.t === 'join') return this.sendTo(ws, { t: 'error', code: 'bad_message', message: 'already joined' });
      const out = this.engine.handle(att.pid, msg, now);
      this.deliver(out, ws);
      if (msg.t === 'leave') {
        ws.serializeAttachment({ pid: null } satisfies Attachment);
        ws.close(1000, 'left');
      }
      await this.afterChange(msg.t, now);
    } catch (err) {
      console.error('room message error', err);
      this.sendTo(ws, { t: 'error', code: 'server_error', message: 'server error' });
    }
  }

  private async onSocketGone(ws: WebSocket): Promise<void> {
    const pid = this.attachment(ws).pid;
    ws.serializeAttachment({ pid: null } satisfies Attachment);
    if (!pid || !this.engine) return;
    // Another live socket for the same player (fast reconnect) → keep the player connected.
    if (this.ctx.getWebSockets().some((o) => o !== ws && this.attachment(o).pid === pid)) return;
    const now = Date.now();
    this.deliver(this.engine.disconnect(pid, now));
    await this.afterChange('disconnect', now);
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    void code;
    void reason;
    await this.onSocketGone(ws);
    try {
      ws.close(1000, 'bye');
    } catch {
      /* already closed */
    }
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.onSocketGone(ws);
  }

  // ───────────────────────── Alarm ─────────────────────────
  async alarm(): Promise<void> {
    this.alarmAt = null;
    if (!this.engine || !this.meta) return;
    const now = Date.now();
    if (now >= this.meta.createdAt + ROOM_MAX_AGE_MS) return this.purge('expired', true);
    const out = this.engine.tick(now);
    this.deliver(out);
    if (this.engine.isEmpty()) {
      if (this.meta.emptySince === null) this.meta.emptySince = now;
      if (now >= this.meta.emptySince + EMPTY_GRACE_MS) return this.purge('empty', true);
    }
    const phaseChanged = this.engine.phase() !== this.persistedPhase;
    if (phaseChanged || (out.length > 0 && !FROZEN_PHASES.has(this.engine.phase())) || (this.dirty && this.persistDue !== null && now >= this.persistDue)) {
      await this.persist();
    } else if (out.length > 0 && !this.dirty) {
      // small change in a frozen phase (e.g. pause flag): batch
      this.dirty = true;
      this.persistDue = now + PERSIST_BATCH_MS;
    }
    await this.schedule();
  }
}
