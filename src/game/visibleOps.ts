// Snapshot slicing + layer/cut resolution for rendering (pure).
import type { Gift, Operation } from '../../shared/types';

export interface RenderLayer {
  op: Operation;
  /** Layer index among non-scissors layers (0 = bottom). */
  layer: number;
  /** Scissors operations applied after this layer (they mask it). */
  cutsAfter: Operation[];
  /** Fraction of this op's cells removed by later scissors (0..1); used to hide 3D parts (bows, pen tubes). */
  cutFraction: number;
}

/**
 * Operations as of a snapshot: first `opCount` by seq, with removed flags from `removedIds`.
 * Without opCount → all operations with their current removed flags.
 */
export function opsAsOf(gift: Gift, opCount?: number, removedIds?: string[]): Operation[] {
  const sorted = gift.operations.slice().sort((a, b) => a.seq - b.seq || (a.id < b.id ? -1 : 1));
  if (opCount === undefined) return sorted.filter((o) => !o.removed);
  const removed = new Set(removedIds ?? []);
  return sorted.slice(0, Math.max(0, opCount)).filter((o) => !removed.has(o.id));
}

export function resolveLayers(ops: Operation[]): RenderLayer[] {
  const layers: RenderLayer[] = [];
  let layer = 0;
  ops.forEach((op, i) => {
    if (op.tool === 'scissors') return;
    const cutsAfter = ops.slice(i + 1).filter((o) => o.tool === 'scissors');
    let cutFraction = 0;
    if (cutsAfter.length && op.geometry.cells.length) {
      const cut = new Set<number>();
      for (const c of cutsAfter) for (const k of c.geometry.cells) cut.add(k);
      cutFraction = op.geometry.cells.filter((k) => cut.has(k)).length / op.geometry.cells.length;
    }
    layers.push({ op, layer: layer++, cutsAfter, cutFraction });
  });
  return layers;
}
