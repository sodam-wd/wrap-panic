// Decoration rotation helpers for the toolbar. Pure.
import { ROTATE_STEP_DEG } from '@shared/constants';

/** Wrap any angle into -180..180 (180 is shown as 180, -180 folds to 180). Snaps to ROTATE_STEP_DEG. */
export function wrapDeg(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  const snapped = Math.round(deg / ROTATE_STEP_DEG) * ROTATE_STEP_DEG;
  let d = ((((snapped + 180) % 360) + 360) % 360) - 180; // -180..179
  if (d === -180) d = 180;
  return d === 0 ? 0 : d; // no -0
}

/** One step left (-1, counter-clockwise ⟲) or right (+1, clockwise ⟳). */
export function stepDeg(deg: number, dir: -1 | 1): number {
  return wrapDeg(deg + dir * ROTATE_STEP_DEG);
}

export function formatDeg(deg: number): string {
  return `${wrapDeg(deg)}°`;
}

/** Ribbon quick toggle: 0° = 세로, 90° = 가로 (contract: 90 on a band ribbon = 가로). */
export function ribbonOrientation(deg: number): 'vertical' | 'horizontal' | null {
  const d = wrapDeg(deg);
  if (d === 0 || d === 180) return 'vertical';
  if (d === 90 || d === -90) return 'horizontal';
  return null;
}
