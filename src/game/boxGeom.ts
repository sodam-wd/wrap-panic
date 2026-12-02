// Box solids for the paper 'box' option. Pure math (no three.js / DOM): used by the op builder
// (hull-projected cells, box cells), the renderer (mesh + hull) and the generated-table tests.
//
// Sizes are WORLD units (objects are shown at OBJECT_SCALE, fridge = radius 1). Every shape of level k has the
// same outer bounding: width = depth = height = BOX_LEVEL_B[k-1]; levels grow geometrically. Shapes only differ
// in how much of that bounding they fill (cube fills it, a cone or triangular prism much less).
// A box stands on the object's floor (its lowest point) and is centered on the object's vertical axis.
// In the object's normalized local space (where samples/cells/anchors live) a solid is world / scale.
import { liveBoxes, requiredBoxLevel } from '../../shared/boxes';
import { BOX_SIZES, type BoxFit, type BoxShape } from '../../shared/constants';
import type { ObjectType } from '../../shared/objects';
import type { Operation, Vec3 } from '../../shared/types';
import type { SurfaceSamples } from './footprint';

/**
 * World bounding size (width = depth = height) of each level, geometric (ratio BOX_LEVEL_RATIO ~1.37).
 * Level 5 = the fridge just fits a cube/cylinder/hex prism; level 1 holds only the smallest objects (dice, mug,
 * smartphone, chocolate in some shapes). Chosen to spread the generated BOX_FIT_LEVEL over levels 2..5.
 */
export const BOX_LEVEL_B = [0.49, 0.669, 0.913, 1.247, 1.703] as const;
export const BOX_LEVEL_RATIO = BOX_LEVEL_B[1] / BOX_LEVEL_B[0];

/** Where a box sits in an object's local space: local = world / scale, floor = object's lowest local y. */
export interface BoxFrame {
  scale: number;
  floorY: number;
}

interface ShapeDef {
  /** Bottom polygon (x, z) inside the unit bounding square [-0.5, 0.5]^2. */
  poly: [number, number][];
  /** Polygon scale at the top (1 = prism, 0 = apex). */
  top: number;
}

const ngon = (n: number, r: number, a0: number): [number, number][] =>
  Array.from({ length: n }, (_, i) => [Math.cos(a0 + (i * 2 * Math.PI) / n) * r, Math.sin(a0 + (i * 2 * Math.PI) / n) * r]);
const square: [number, number][] = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]];

/** Unit-bounding shape definitions (all fit inside the same 1 x 1 x 1 bounding). */
export const BOX_SHAPE_DEFS: Record<BoxShape, ShapeDef> = {
  cube: { poly: square, top: 1 },
  cylinder: { poly: ngon(24, 0.5, Math.PI / 24), top: 1 },
  cone: { poly: ngon(24, 0.5, Math.PI / 24), top: 0 },
  // Isosceles triangle spanning the bounding square, flat side toward the front (+z).
  triPrism: { poly: [[-0.5, 0.5], [0.5, 0.5], [0, -0.5]], top: 1 },
  hexPrism: { poly: ngon(6, 0.5, 0), top: 1 },
  pyramid: { poly: square, top: 0 },
};

export interface Plane {
  n: Vec3; // unit outward normal
  d: number; // n·p <= d inside
}

export interface BoxSolid {
  key: string;
  shape: BoxShape;
  size: number;
  /** Bottom polygon in local units. */
  poly: [number, number][];
  top: number;
  yBot: number;
  yTop: number;
  /** Side planes (k = face between vertex k and k+1), bottom, top (omitted for apex shapes). */
  planes: Plane[];
}

export function clampBoxSize(size: number): number {
  const s = Math.round(Number.isFinite(size) ? size : 3);
  return Math.min(BOX_SIZES[BOX_SIZES.length - 1], Math.max(BOX_SIZES[0], s));
}

const sub3 = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross3 = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot3 = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Polygon vertex i at height y (polygon shrinks linearly toward the axis for apex shapes). */
export function ringVertex(s: Pick<BoxSolid, 'poly' | 'top' | 'yBot' | 'yTop'>, i: number, y: number): Vec3 {
  const t = (y - s.yBot) / (s.yTop - s.yBot);
  const k = 1 + (s.top - 1) * t;
  const p = s.poly[((i % s.poly.length) + s.poly.length) % s.poly.length];
  return [p[0] * k, y, p[1] * k];
}

function makeSolid(shape: BoxShape, size: number, L: number, yBot: number, key: string): BoxSolid {
  const def = BOX_SHAPE_DEFS[shape] ?? BOX_SHAPE_DEFS.cube;
  const s = { poly: def.poly.map(([x, z]) => [x * L, z * L] as [number, number]), top: def.top, yBot, yTop: yBot + L };
  const c: Vec3 = [0, yBot + 0.25 * L, 0];
  const planes: Plane[] = [];
  for (let i = 0; i < s.poly.length; i++) {
    const A = ringVertex(s, i, s.yBot);
    const B = ringVertex(s, i + 1, s.yBot);
    const C = s.top > 0 ? ringVertex(s, i, s.yTop) : ([0, s.yTop, 0] as Vec3);
    let n = cross3(sub3(B, A), sub3(C, A));
    const l = Math.hypot(...n) || 1;
    n = [n[0] / l, n[1] / l, n[2] / l];
    if (dot3(n, sub3(c, A)) > 0) n = [-n[0], -n[1], -n[2]];
    planes.push({ n, d: dot3(n, A) });
  }
  planes.push({ n: [0, -1, 0], d: -s.yBot });
  if (s.top > 0) planes.push({ n: [0, 1, 0], d: s.yTop });
  return { key, shape, size, ...s, planes };
}

const solidCache = new Map<string, BoxSolid>();

/** Box solid in an object's local space. */
export function boxSolid(shape: BoxShape, size: number, frame: BoxFrame): BoxSolid {
  const lvl = clampBoxSize(size);
  const key = `${shape}|${lvl}|${frame.scale}|${frame.floorY}`;
  let s = solidCache.get(key);
  if (!s) {
    s = makeSolid(shape, lvl, BOX_LEVEL_B[lvl - 1] / frame.scale, frame.floorY, key);
    solidCache.set(key, s);
  }
  return s;
}

/** Unit solid (bounding 1, floor at y = 0) of a shape; scaling it by B about the floor center gives level B. */
const unitCache = new Map<BoxShape, BoxSolid>();
function unitSolid(shape: BoxShape): BoxSolid {
  let s = unitCache.get(shape);
  if (!s) unitCache.set(shape, (s = makeSolid(shape, 0, 1, 0, `unit|${shape}`)));
  return s;
}

/** Smallest bounding size B (world) of a shape that contains point p (world, relative to the floor center). */
export function requiredB(shape: BoxShape, p: Vec3): number {
  let b = 0;
  for (const pl of unitSolid(shape).planes) if (pl.d > 1e-9) b = Math.max(b, dot3(pl.n, p) / pl.d);
  return b;
}

/** Level (1..5) whose bounding is >= B; 6 when even level 5 is too small. */
export function levelForB(b: number): number {
  for (let l = 0; l < BOX_LEVEL_B.length; l++) if (BOX_LEVEL_B[l] >= b * (1 - 1e-9)) return l + 1;
  return BOX_LEVEL_B.length + 1;
}

/** Smallest level of `shape` containing every local vertex (flattened xyz) of an object; 6 = none. */
export function fitLevelForObject(shape: BoxShape, positions: ArrayLike<number>, frame: BoxFrame): number {
  let b = 0;
  for (let i = 0; i + 2 < positions.length; i += 3)
    b = Math.max(b, requiredB(shape, [positions[i] * frame.scale, (positions[i + 1] - frame.floorY) * frame.scale, positions[i + 2] * frame.scale]));
  return levelForB(b);
}

/**
 * Smallest level of `outer` that holds a box of `inner` shape/size (same floor, strictly larger so the walls do
 * not coincide). 6 = not possible. Generated into shared/boxes.ts BOX_NEST_LEVEL.
 */
export function nestLevel(inner: BoxShape, innerSize: number, outer: BoxShape): number {
  const s = makeSolid(inner, innerSize, BOX_LEVEL_B[clampBoxSize(innerSize) - 1], 0, 'tmp');
  let b = 0;
  for (let i = 0; i < s.poly.length; i++) for (const y of [s.yBot, s.yTop]) b = Math.max(b, requiredB(outer, ringVertex(s, i, y)));
  return levelForB(b * (1 + 1e-3));
}

export function boxContains(s: BoxSolid, p: Vec3, eps = 1e-6): boolean {
  for (const pl of s.planes) if (dot3(pl.n, p) > pl.d + eps) return false;
  return true;
}

/** Exit point of the ray from the object center (origin) along dir. */
export function boxRayExit(s: BoxSolid, dir: Vec3): { p: Vec3; n: Vec3; t: number } {
  const l = Math.hypot(dir[0], dir[1], dir[2]) || 1;
  const d: Vec3 = [dir[0] / l, dir[1] / l, dir[2] / l];
  let best = Infinity;
  let bn: Vec3 = [0, 1, 0];
  for (const pl of s.planes) {
    const nd = dot3(pl.n, d);
    if (nd <= 1e-9) continue;
    const t = pl.d / nd;
    if (t > 1e-6 && t < best) {
      best = t;
      bn = pl.n;
    }
  }
  if (!Number.isFinite(best)) best = 1;
  return { p: [d[0] * best, d[1] * best, d[2] * best], n: [bn[0], bn[1], bn[2]], t: best };
}

/** Max |coordinate| of a solid's vertices (local units). */
export function solidMaxCoord(s: BoxSolid): number {
  let m = 0;
  for (let i = 0; i < s.poly.length; i++) for (const y of [s.yBot, s.yTop]) for (const c of ringVertex(s, i, y)) m = Math.max(m, Math.abs(c));
  return m;
}

/** Max distance of a solid's vertices from the object center (local units). */
export function solidRadius(s: BoxSolid): number {
  let m = 0;
  for (let i = 0; i < s.poly.length; i++) for (const y of [s.yBot, s.yTop]) m = Math.max(m, Math.hypot(...ringVertex(s, i, y)));
  return m;
}

/**
 * Size factor for decorations attached to a box hull, in object-local units, at least 1: the box is
 * treated like a bare object of radius 0.75 x its bounding size (between its half size and its corner radius), so
 * decorations look about as big on a box as on an object of that size. Deterministic from the solid (client
 * builder and renderer agree).
 */
export const HULL_FACTOR_PER_SIZE = 0.75;
export function hullFactor(s: BoxSolid): number {
  return Math.max(1, (s.yTop - s.yBot) * HULL_FACTOR_PER_SIZE);
}

const hullCache = new WeakMap<SurfaceSamples, Map<string, SurfaceSamples>>();

/**
 * Object surface samples projected radially (from the object center) onto a box hull. Operations placed on
 * a box compute their cells with these, so cells stay indices into the object's SURFACE_SAMPLES.
 */
export function hullSamples(samples: SurfaceSamples, s: BoxSolid): SurfaceSamples {
  let m = hullCache.get(samples);
  if (!m) hullCache.set(samples, (m = new Map()));
  const hit = m.get(s.key);
  if (hit) return hit;
  const count = samples.positions.length / 3;
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const k = i * 3;
    let dir: Vec3 = [samples.positions[k], samples.positions[k + 1], samples.positions[k + 2]];
    if (Math.hypot(...dir) < 1e-4) dir = [samples.normals[k], samples.normals[k + 1], samples.normals[k + 2]];
    const e = boxRayExit(s, dir);
    positions.set(e.p, k);
    normals.set(e.n, k);
  }
  const out = { positions, normals };
  m.set(s.key, out);
  return out;
}

function hashStr(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fraction of the object height (from the top) left uncovered by an open box. */
export const OPEN_TOP_FRACTION = 0.25;

/**
 * Covered object samples for a box: snug/loose = all; open = all except the top region of the object;
 * torn = deterministic 50–70% (seeded by op id), torn away mostly from the top with a ragged edge.
 */
export function boxCells(fit: BoxFit, samples: SurfaceSamples, opId: string): number[] {
  const count = samples.positions.length / 3;
  const all = Array.from({ length: count }, (_, i) => i);
  if (fit === 'snug' || fit === 'loose') return all;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < count; i++) {
    const y = samples.positions[i * 3 + 1];
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  const H = Math.max(1e-6, maxY - minY);
  const hNorm = (i: number) => (samples.positions[i * 3 + 1] - minY) / H;
  if (fit === 'open') return all.filter((i) => hNorm(i) < 1 - OPEN_TOP_FRACTION);
  const r = rng(hashStr(`box-torn:${opId}`));
  const keep = 0.5 + 0.2 * r();
  const keyed = all.map((i) => ({ i, k: hNorm(i) + 0.45 * r() }));
  keyed.sort((a, b) => a.k - b.k || a.i - b.i);
  return keyed
    .slice(0, Math.round(count * keep))
    .map((x) => x.i)
    .sort((a, b) => a - b);
}

/**
 * Size level a box is drawn (and attached to) at. snug/loose: its own size. open/torn: the chosen box is too
 * small to contain the object, so it is shown burst/unclosed around it at the size it would have needed
 * (max(size, required), at most 5) — the object stays inside the walls and pokes out of the top/holes.
 */
export function boxVisualSize(objectType: ObjectType, ops: readonly Operation[], boxOp: Operation): number {
  const b = boxOp.geometry.box;
  if (!b) return 3;
  if (b.fit === 'snug' || b.fit === 'loose') return clampBoxSize(b.size);
  const before = ops.filter((o) => o !== boxOp && o.seq < boxOp.seq);
  const req = requiredBoxLevel(objectType, b.shape, liveBoxes(before));
  return clampBoxSize(Math.max(b.size, req));
}

