// Graphics levels (설정: auto/low/mid/high; 'auto' is resolved by the UI before passing down).
export type GraphicsLevel = 'low' | 'mid' | 'high';

export interface QualityProfile {
  dpr: [number, number];
  antialias: boolean;
  shadows: boolean;
  /** Factory decoration detail (gears, pipes, lamps). */
  decor: 'min' | 'full';
  shadowMapSize: number;
}

export const QUALITY: Record<GraphicsLevel, QualityProfile> = {
  low: { dpr: [1, 1], antialias: false, shadows: false, decor: 'min', shadowMapSize: 512 },
  mid: { dpr: [1, 1.5], antialias: true, shadows: false, decor: 'full', shadowMapSize: 1024 },
  high: { dpr: [1, 2], antialias: true, shadows: true, decor: 'full', shadowMapSize: 1024 },
};

export function quality(level: GraphicsLevel | undefined): QualityProfile {
  return QUALITY[level ?? 'mid'] ?? QUALITY.mid;
}

/** Suggested level for 'auto' (UI may use this). */
export function autoGraphicsLevel(): GraphicsLevel {
  if (typeof navigator === 'undefined') return 'mid';
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 4;
  const cores = navigator.hardwareConcurrency ?? 4;
  const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  if (mem <= 2 || cores <= 4) return 'low';
  if (mobile) return 'mid';
  return 'high';
}
