// Pure helpers to merge incremental `ops` deltas and optimistic local ops into a gift.
import type { Gift, Operation, OperationDraft } from '@shared/types';

/** Merge stamped ops (replace by id, append new), keep layer order by seq. Returns a new gift. */
export function mergeOps(gift: Gift, ops: Operation[]): Gift {
  if (!ops.length) return gift;
  const byId = new Map(gift.operations.map((o) => [o.id, o] as const));
  for (const op of ops) byId.set(op.id, op);
  const operations = [...byId.values()].sort((a, b) => a.seq - b.seq);
  return { ...gift, operations };
}

/** Provisional seq offset so optimistic ops render on top until the authority stamps them. */
export const PROVISIONAL_SEQ = 1_000_000;

export function provisionalOps(
  drafts: OperationDraft[],
  author: string,
  station: number,
  startIndex: number,
  now = Date.now(),
): Operation[] {
  return drafts.map((d, i) => ({
    ...d,
    author,
    station,
    removed: false,
    seq: PROVISIONAL_SEQ + startIndex + i,
    t: now,
  }));
}

export function isProvisional(op: Operation): boolean {
  return op.seq >= PROVISIONAL_SEQ;
}

/** Mark an op removed locally (optimistic undo). */
export function markRemoved(gift: Gift, opId: string): Gift {
  return { ...gift, operations: gift.operations.map((o) => (o.id === opId ? { ...o, removed: true } : o)) };
}

/** Drop provisional ops (authoritative full state arrived or the authority rejected them). */
export function dropProvisional(gift: Gift): Gift {
  if (!gift.operations.some(isProvisional)) return gift;
  return { ...gift, operations: gift.operations.filter((o) => !isProvisional(o)) };
}

/** Latest non-removed op authored by `playerId` (undo target). */
export function lastOwnOp(gift: Gift | null, playerId: string | null): Operation | null {
  if (!gift || !playerId) return null;
  for (let i = gift.operations.length - 1; i >= 0; i--) {
    const op = gift.operations[i];
    if (op.author === playerId && !op.removed) return op;
  }
  return null;
}
