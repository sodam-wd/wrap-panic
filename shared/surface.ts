// Deterministic surface sampling contract (values used by scoring on server and client).
// Every object's normalized surface is represented by SURFACE_SAMPLES points distributed uniformly by area,
// generated deterministically by src/scene (seeded triangle sampling on the normalized mesh).
// Operation.geometry.cells lists the sample indices an operation covers. Coverage C = covered / SURFACE_SAMPLES.
export const SURFACE_SAMPLES = 256;

/** Minimum cells for an operation to count as "valid" (excludes 극소 재료). */
export const MIN_VALID_CELLS = 2;
/** Two ops of the same tool with >= this Jaccard overlap of cells count once (동일 위치 반복 방지). */
export const DUPLICATE_OVERLAP = 0.8;

export function isValidCellList(cells: unknown): cells is number[] {
  if (!Array.isArray(cells) || cells.length > SURFACE_SAMPLES) return false;
  const seen = new Set<number>();
  for (const c of cells) {
    if (!Number.isInteger(c) || c < 0 || c >= SURFACE_SAMPLES || seen.has(c)) return false;
    seen.add(c);
  }
  return true;
}
