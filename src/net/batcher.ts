// Batches `action` ops (~150ms) so the Durable Object receives few messages (Cloudflare free-plan optimization).
import { LIMITS } from '@shared/constants';
import type { ClientMsg } from '@shared/protocol';
import type { OperationDraft } from '@shared/types';

export const ACTION_BATCH_MS = 150;
/** Byte budget per action message: server input limit minus headroom (~28KB of 32KB). */
export const ACTION_MAX_BYTES = LIMITS.maxMessageBytes - 4 * 1024;

const encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
/** UTF-8 byte length of a string (≥ the server's UTF-16 length check, so splitting by it is conservative). */
export function utf8Bytes(s: string): number {
  if (encoder) return encoder.encode(s).length;
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff) {
      n += 4;
      i++;
    } else n += 3;
  }
  return n;
}

/**
 * Split one gift's ops into action messages, each ≤ maxOps ops and ≤ maxBytes serialized UTF-8 bytes.
 * Order is preserved. A single op larger than the budget is sent alone as-is (the authority rejects it).
 */
export function chunkActions(giftId: string, ops: OperationDraft[], maxBytes = ACTION_MAX_BYTES, maxOps: number = LIMITS.maxOpsPerMessage): ClientMsg[] {
  const out: ClientMsg[] = [];
  const envelope = utf8Bytes(JSON.stringify({ t: 'action', giftId, ops: [] }));
  let cur: OperationDraft[] = [];
  let bytes = envelope;
  for (const op of ops) {
    const b = utf8Bytes(JSON.stringify(op)) + (cur.length ? 1 : 0); // +1 for the comma
    if (cur.length && (cur.length >= maxOps || bytes + b > maxBytes)) {
      out.push({ t: 'action', giftId, ops: cur });
      cur = [];
      bytes = envelope;
      cur.push(op);
      bytes += b - 1;
    } else {
      cur.push(op);
      bytes += b;
    }
  }
  if (cur.length) out.push({ t: 'action', giftId, ops: cur });
  return out;
}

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
      for (const m of chunkActions(giftId, ops)) this.emit(m);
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
