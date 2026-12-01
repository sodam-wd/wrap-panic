// In-browser authority for single/free modes: runs the shared engine locally (zero server requests).
// The engine is pure; this host drives tick() with setTimeout at nextDeadline().
import { createEngine } from '@shared/engine';
import type { Engine, EngineOutput } from '@shared/engine/api';
import type { ClientMsg, ServerMsg, Transport, TransportStatus } from '@shared/protocol';
import type { Mode } from '@shared/types';

export const LOCAL_ROOM_CODE = 'LOCAL1';

export class LocalTransport implements Transport {
  private engine: Engine;
  private playerId: string | null = null;
  private msgCbs = new Set<(m: ServerMsg) => void>();
  private statusCbs = new Set<(s: TransportStatus) => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private closed = false;

  constructor(
    readonly mode: Extract<Mode, 'single' | 'free'>,
    private readonly now: () => number = () => Date.now(),
  ) {
    const seed = Math.floor(Math.random() * 0x7fffffff);
    this.engine = createEngine({ code: LOCAL_ROOM_CODE, seed, now: this.now(), mode });
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this.onVisible);
  }

  private onVisible = () => {
    if (document.visibilityState === 'visible') this.runTick();
  };

  private deliver(out: EngineOutput[]) {
    const mine = out.filter((o) => o.to === this.playerId).map((o) => o.msg);
    if (!mine.length) return;
    // async like a network, but ordered
    queueMicrotask(() => {
      if (this.closed) return;
      for (const m of mine) for (const cb of this.msgCbs) cb(m);
    });
  }

  private reschedule() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.closed) return;
    const d = this.engine.nextDeadline();
    if (d == null) return;
    const ms = Math.max(0, d - this.now());
    // browsers clamp long timeouts; re-check at most every 30s
    this.timer = setTimeout(() => this.runTick(), Math.min(ms + 5, 30_000));
  }

  private runTick() {
    if (this.closed) return;
    // Catch up if the tab was throttled: tick until the next deadline is in the future.
    for (let i = 0; i < 64; i++) {
      const d = this.engine.nextDeadline();
      if (d == null || d > this.now()) break;
      this.deliver(this.engine.tick(this.now()));
    }
    this.reschedule();
  }

  send(msg: ClientMsg): void {
    if (this.closed) return;
    try {
      if (msg.t === 'join') {
        const r = this.engine.join(msg, this.now());
        if (r.playerId) this.playerId = r.playerId;
        // Outputs are addressed to the new id; set it before delivering.
        this.deliver(r.out);
      } else if (this.playerId) {
        if (msg.t === 'leave') {
          this.close();
          return;
        }
        this.deliver(this.engine.handle(this.playerId, msg, this.now()));
      }
    } catch (e) {
      console.error('[local engine]', e);
      const err: ServerMsg = { t: 'error', code: 'server_error', message: '로컬 게임 처리 중 오류가 발생했어요.' };
      queueMicrotask(() => this.msgCbs.forEach((cb) => cb(err)));
    }
    this.runTick();
  }

  onMessage(cb: (msg: ServerMsg) => void): () => void {
    this.msgCbs.add(cb);
    return () => this.msgCbs.delete(cb);
  }

  onStatus(cb: (s: TransportStatus) => void): () => void {
    this.statusCbs.add(cb);
    cb(this.closed ? 'closed' : 'open');
    return () => this.statusCbs.delete(cb);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.onVisible);
    for (const cb of this.statusCbs) cb('closed');
  }
}
