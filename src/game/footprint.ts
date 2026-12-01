// Pure math for operation footprints (no three.js / DOM), shared by the op builder (cells) and the
// renderer (shader uniforms) so what you see matches what is scored.
import type { Vec3 } from '../../shared/types';

export interface SurfaceSamples {
  /** SURFACE_SAMPLES * 3 object-local positions (object fits radius 1). */
  positions: Float32Array;
  /** SURFACE_SAMPLES * 3 unit normals. */
  normals: Float32Array;
}

export const TAPE_HALF_WIDTH = 0.08;
export const TAPE_MIN_HALF_LENGTH = 0.12;
export const TAPE_DEFAULT_HALF_LENGTH = 0.35;
export const TAPE_MAX_HALF_LENGTH = 1;
export const RIBBON_HALF_WIDTH = 0.07;
export const RIBBON_SCALE = 0.5;
export const PEN_TEXT_SCALE = 0.55;
/** Minimum footprint radius around pen stroke points for coverage cells. */
export const PEN_CELL_RADIUS = 0.1;
/** Footprint rejects samples whose normal faces away from the anchor normal (thin-wall protection). */
export const NORMAL_DOT_MIN = -0.2;
export const SCALE_MIN = 0.02;
export const SCALE_MAX = 1;

export type Footprint =
  | { kind: 'circle'; p: Vec3; n: Vec3; r: number }
  | { kind: 'rect'; p: Vec3; n: Vec3; d: Vec3; halfLen: number; halfWid: number }
  | { kind: 'band'; p: Vec3; planeN: Vec3; halfWid: number }
  | { kind: 'stroke'; points: Vec3[]; r: number }
  | { kind: 'all' };

export const q3 = (v: number) => Math.round(v * 1000) / 1000;
export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
export function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
export function normalize(a: Vec3): Vec3 {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}
export function sub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

/** Deterministic tangent frame for a normal. rot rotates the tangent around n. */
export function tangentFrame(n: Vec3, rot = 0): { t: Vec3; b: Vec3 } {
  const nn = normalize(n);
  const ref: Vec3 = Math.abs(nn[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const t0 = normalize(cross(ref, nn));
  const b0 = cross(nn, t0);
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const t: Vec3 = [t0[0] * c + b0[0] * s, t0[1] * c + b0[1] * s, t0[2] * c + b0[2] * s];
  return { t, b: cross(nn, t) };
}

/** rot (radians around n) such that the frame tangent points along direction dir projected on the tangent plane. */
export function rotForDirection(n: Vec3, dir: Vec3): number {
  const { t, b } = tangentFrame(n, 0);
  const x = dot(dir, t);
  const y = dot(dir, b);
  if (Math.abs(x) < 1e-9 && Math.abs(y) < 1e-9) return 0;
  return Math.atan2(y, x);
}

function sample(s: SurfaceSamples, i: number): { p: Vec3; n: Vec3 } {
  const k = i * 3;
  return {
    p: [s.positions[k], s.positions[k + 1], s.positions[k + 2]],
    n: [s.normals[k], s.normals[k + 1], s.normals[k + 2]],
  };
}

export function sampleInFootprint(fp: Footprint, p: Vec3, n: Vec3): boolean {
  switch (fp.kind) {
    case 'all':
      return true;
    case 'circle': {
      const d = sub(p, fp.p);
      return dot(d, d) <= fp.r * fp.r && dot(n, fp.n) >= NORMAL_DOT_MIN;
    }
    case 'rect': {
      const d = sub(p, fp.p);
      const side = cross(fp.n, fp.d);
      return (
        Math.abs(dot(d, fp.d)) <= fp.halfLen &&
        Math.abs(dot(d, side)) <= fp.halfWid &&
        Math.abs(dot(d, fp.n)) <= Math.max(fp.halfLen, 0.3) &&
        dot(n, fp.n) >= NORMAL_DOT_MIN
      );
    }
    case 'band':
      return Math.abs(dot(sub(p, fp.p), fp.planeN)) <= fp.halfWid;
    case 'stroke': {
      const r2 = fp.r * fp.r;
      for (const q of fp.points) {
        const d = sub(p, q);
        if (dot(d, d) <= r2) return true;
      }
      return false;
    }
  }
}

/** Distance used to top up tiny footprints with nearest samples. */
function footprintCenterDist(fp: Footprint, p: Vec3): number {
  switch (fp.kind) {
    case 'all':
      return 0;
    case 'circle':
    case 'rect':
      return Math.hypot(...sub(p, fp.p));
    case 'band':
      return Math.abs(dot(sub(p, fp.p), fp.planeN));
    case 'stroke': {
      let best = Infinity;
      for (const q of fp.points) best = Math.min(best, Math.hypot(...sub(p, q)));
      return best;
    }
  }
}

/** Sorted sample indices covered by a footprint; at least `minCells` (nearest samples added). */
export function cellsForFootprint(s: SurfaceSamples, fp: Footprint, minCells: number): number[] {
  const count = s.positions.length / 3;
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const { p, n } = sample(s, i);
    if (sampleInFootprint(fp, p, n)) out.push(i);
  }
  if (out.length >= minCells) return out;
  const have = new Set(out);
  const order = Array.from({ length: count }, (_, i) => i)
    .filter((i) => !have.has(i))
    .map((i) => ({ i, d: footprintCenterDist(fp, sample(s, i).p) }))
    .sort((a, b) => a.d - b.d || a.i - b.i);
  for (const o of order) {
    if (out.length >= minCells) break;
    out.push(o.i);
  }
  return out.sort((a, b) => a - b);
}
