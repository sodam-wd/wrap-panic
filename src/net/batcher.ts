// Batches `action` ops (~150ms) so the Durable Object receives few messages (Cloudflare free-plan optimization).
import { LIMITS } from '@shared/constants';
import type { ClientMsg } from '@shared/protocol';
import type { OperationDraft } from '@shared/types';

export const ACTION_BATCH_MS = 150;

type Timer = ReturnType<typeof setTimeout>;

export class ActionBatcher {
  private pending = new Map<string, OperationDraft[]>();
  private timer: Timer | null = null;

  constructor(
    private readonly emit: (msg: ClientMsg) => void,
    private readonly delayMs = ACTION_BATCH_MS,
    private readonly schedule: (fn: () => void, ms: number) => Timer = (fn, ms) => setTimeout(fn, ms),
    private readonly cancel: (t: Timer) => void = (t) => clearTimeout(t),
  ) {}

  /** Actions are buffered; any other message flushes buffered actions first (keeps order, e.g. undo). */
  send(msg: ClientMsg): void {
    if (msg.t === 'action') {
      const list = this.pending.get(msg.giftId) ?? [];
      list.push(...msg.ops);
      this.pending.set(msg.giftId, list);
      if (list.length >= LIMITS.maxOpsPerMessage) this.flush();
      else if (!this.timer) this.timer = this.schedule(() => this.flush(), this.delayMs);
      return;
    }
    this.flush();
    this.emit(msg);
  }

  flush(): void {
    if (this.timer) {
      this.cancel(this.timer);
      this.timer = null;
    }
    const entries = [...this.pending];
    this.pending.clear();
    for (const [giftId, ops] of entries) {
      for (let i = 0; i < ops.length; i += LIMITS.maxOpsPerMessage) {
        this.emit({ t: 'action', giftId, ops: ops.slice(i, i + LIMITS.maxOpsPerMessage) });
      }
    }
  }

  get size(): number {
    let n = 0;
    for (const ops of this.pending.values()) n += ops.length;
    return n;
  }

  clear(): void {
    if (this.timer) this.cancel(this.timer);
    this.timer = null;
    this.pending.clear();
  }
}
