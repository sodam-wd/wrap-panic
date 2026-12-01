// Own-undo helpers: a player may undo only their own (not yet removed) operations.
import type { Gift, Operation } from '../../shared/types';

/** Own live operations on the gift, oldest → newest by seq. */
export function ownLiveOps(gift: Gift | null, myId: string): Operation[] {
  if (!gift) return [];
  return gift.operations.filter((o) => o.author === myId && !o.removed).sort((a, b) => a.seq - b.seq);
}

/** Id of the newest own operation that can be undone (send `{t:'undo', giftId, opId}`), or null. */
export function lastOwnOpId(gift: Gift | null, myId: string): string | null {
  const ops = ownLiveOps(gift, myId);
  return ops.length ? ops[ops.length - 1].id : null;
}

export function canUndo(gift: Gift | null, myId: string): boolean {
  return lastOwnOpId(gift, myId) !== null;
}

/** Local optimistic undo (used by tests / local previews): marks the op removed if it is mine. */
export function applyUndo(gift: Gift, myId: string, opId: string): Gift {
  return {
    ...gift,
    operations: gift.operations.map((o) => (o.id === opId && o.author === myId ? { ...o, removed: true } : o)),
  };
}
