// Pure: reconstruct a gift as it was at a snapshot (gallery initial/middle/final, share images).
import type { Gift, Snapshot } from '@shared/types';

export function giftAtSnapshot(gift: Gift, snap: Snapshot): Gift {
  const sorted = [...gift.operations].sort((a, b) => a.seq - b.seq);
  const removed = new Set(snap.removedIds);
  const operations = sorted.slice(0, Math.max(0, snap.opCount)).map((o) => ({ ...o, removed: removed.has(o.id) }));
  return { ...gift, operations, stage: snap.station + 1 };
}

export type GalleryStage = 'initial' | 'middle' | 'final';
export const GALLERY_STAGES: { id: GalleryStage; labelKo: string }[] = [
  { id: 'initial', labelKo: '초기' },
  { id: 'middle', labelKo: '중간' },
  { id: 'final', labelKo: '최종' },
];

/** initial = after the first station, middle = middle snapshot, final = the shipped gift. */
export function giftAtStage(gift: Gift, stage: GalleryStage): Gift {
  const snaps = [...gift.snapshots].sort((a, b) => a.revision - b.revision);
  if (stage === 'final' || snaps.length === 0) return gift;
  if (stage === 'initial') return giftAtSnapshot(gift, snaps[0]);
  return giftAtSnapshot(gift, snaps[Math.floor((snaps.length - 1) / 2)]);
}

/** Distinct stages only: 1 station → final only; 2 → initial+final; ≥3 → all three. */
export function availableStages(gift: Gift): GalleryStage[] {
  const n = gift.snapshots.length;
  const mid = Math.floor((n - 1) / 2);
  const out: GalleryStage[] = [];
  if (n >= 2) out.push('initial');
  if (n >= 3 && mid !== 0 && mid !== n - 1) out.push('middle');
  out.push('final');
  return out;
}

/** Player ids that left at least one visible (not removed) operation on the gift. */
export function contributors(gift: Gift): string[] {
  const ids: string[] = [];
  for (const o of gift.operations) if (!o.removed && !ids.includes(o.author)) ids.push(o.author);
  return ids;
}
