// Box meshes built from the pure solids in src/game/boxGeom.ts (object-local units). Low-poly flat faces,
// subdivided so wrap shells / ragged tears / footprints on the hull have enough vertices.
import * as THREE from 'three';
import type { BoxFit } from '../../shared/constants';
import { type BoxSolid } from '../game/boxGeom';
import { mulberry32 } from './objects/surface';

type V = [number, number, number];

interface FrustumOpts {
  bottom: boolean;
  top: boolean;
  /** Max edge length of subdivided triangles. */
  spacing: number;
  /** Drop a triangle by its centroid (tears). */
  drop?: (x: number, y: number, z: number) => boolean;
}

/** Part of a solid between two heights: polygon `poly` scaled by sBot at yBot and sTop at yTop. */
interface Frustum {
  poly: [number, number][];
  yBot: number;
  yTop: number;
  sBot: number;
  sTop: number;
}

/** Polygon scale of the solid at height y. */
const scaleAt = (s: BoxSolid, y: number) => 1 + (s.top - 1) * ((y - s.yBot) / (s.yTop - s.yBot));
const part = (s: BoxSolid, y0: number, y1: number): Frustum => ({ poly: s.poly, yBot: y0, yTop: y1, sBot: scaleAt(s, y0), sTop: scaleAt(s, y1) });

function ring(f: Frustum, i: number, y: number): V {
  const t = (y - f.yBot) / (f.yTop - f.yBot);
  const k = f.sBot + (f.sTop - f.sBot) * t;
  const p = f.poly[((i % f.poly.length) + f.poly.length) % f.poly.length];
  return [p[0] * k, y, p[1] * k];
}

const lerp = (a: V, b: V, t: number): V => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const len = (a: V, b: V) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

class TriSink {
  pos: number[] = [];
  nor: number[] = [];
  constructor(private drop?: (x: number, y: number, z: number) => boolean) {}
  tri(a: V, b: V, c: V, n: V) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const gx = uy * vz - uz * vy, gy = uz * vx - ux * vz, gz = ux * vy - uy * vx;
    if (Math.hypot(gx, gy, gz) < 1e-12) return;
    if (this.drop && this.drop((a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3)) return;
    // Counter-clockwise seen from outside (front faces outward: raycasts/culling hit the near side).
    if (gx * n[0] + gy * n[1] + gz * n[2] < 0) [b, c] = [c, b];
    this.pos.push(...a, ...b, ...c);
    this.nor.push(...n, ...n, ...n);
  }
  /** Quad a-b-c-d (bilinear) subdivided. */
  quad(a: V, b: V, c: V, d: V, n: V, spacing: number) {
    const cols = Math.max(1, Math.ceil(Math.max(len(a, b), len(d, c)) / spacing));
    const rows = Math.max(1, Math.ceil(Math.max(len(a, d), len(b, c)) / spacing));
    const P = (i: number, j: number) => lerp(lerp(a, b, i / cols), lerp(d, c, i / cols), j / rows);
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        const p00 = P(i, j), p10 = P(i + 1, j), p11 = P(i + 1, j + 1), p01 = P(i, j + 1);
        this.tri(p00, p10, p11, n);
        this.tri(p00, p11, p01, n);
      }
  }
  /** Triangle subdivided into m^2. */
  fan(a: V, b: V, c: V, n: V, spacing: number) {
    const m = Math.max(1, Math.ceil(Math.max(len(a, b), len(b, c), len(a, c)) / spacing));
    const P = (i: number, j: number): V => {
      const u = i / m, v = j / m;
      return [a[0] + (b[0] - a[0]) * u + (c[0] - a[0]) * v, a[1] + (b[1] - a[1]) * u + (c[1] - a[1]) * v, a[2] + (b[2] - a[2]) * u + (c[2] - a[2]) * v];
    };
    for (let j = 0; j < m; j++)
      for (let i = 0; i + j < m; i++) {
        this.tri(P(i, j), P(i + 1, j), P(i, j + 1), n);
        if (i + j + 1 < m) this.tri(P(i + 1, j), P(i + 1, j + 1), P(i, j + 1), n);
      }
  }
}

function frustum(f: Frustum, o: FrustumOpts, sink = new TriSink(o.drop)): TriSink {
  const n = f.poly.length;
  const mid: V = [0, f.yBot + 0.25 * (f.yTop - f.yBot), 0];
  for (let i = 0; i < n; i++) {
    const A = ring(f, i, f.yBot), B = ring(f, i + 1, f.yBot), C = ring(f, i + 1, f.yTop), D = ring(f, i, f.yTop);
    const u: V = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
    const w: V = f.sTop > 1e-9 ? [D[0] - A[0], D[1] - A[1], D[2] - A[2]] : [-A[0], f.yTop - A[1], -A[2]];
    let nn: V = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const l = Math.hypot(...nn) || 1;
    nn = [nn[0] / l, nn[1] / l, nn[2] / l];
    if (nn[0] * (mid[0] - A[0]) + nn[1] * (mid[1] - A[1]) + nn[2] * (mid[2] - A[2]) > 0) nn = [-nn[0], -nn[1], -nn[2]];
    sink.quad(A, B, C, D, nn, o.spacing);
  }
  if (o.bottom) for (let i = 0; i < n; i++) sink.fan([0, f.yBot, 0], ring(f, i + 1, f.yBot), ring(f, i, f.yBot), [0, -1, 0], o.spacing);
  if (o.top && f.sTop > 1e-6) for (let i = 0; i < n; i++) sink.fan([0, f.yTop, 0], ring(f, i, f.yTop), ring(f, i + 1, f.yTop), [0, 1, 0], o.spacing);
  return sink;
}

function toGeometry(sink: TriSink, offset: 'flat' | 'smooth'): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array(sink.pos);
  const nor = new Float32Array(sink.nor);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  let off = nor.slice();
  if (offset === 'smooth') {
    // Average normals at shared positions so offset shells stay closed across edges.
    const sums = new Map<string, V>();
    const key = (i: number) => `${Math.round(pos[i * 3] * 1e4)},${Math.round(pos[i * 3 + 1] * 1e4)},${Math.round(pos[i * 3 + 2] * 1e4)}`;
    const count = pos.length / 3;
    for (let i = 0; i < count; i++) {
      const k = key(i);
      const s = sums.get(k) ?? [0, 0, 0];
      s[0] += nor[i * 3];
      s[1] += nor[i * 3 + 1];
      s[2] += nor[i * 3 + 2];
      sums.set(k, s);
    }
    off = new Float32Array(nor.length);
    for (let i = 0; i < count; i++) {
      const s = sums.get(key(i))!;
      const l = Math.hypot(...s) || 1;
      off[i * 3] = s[0] / l;
      off[i * 3 + 1] = s[1] / l;
      off[i * 3 + 2] = s[2] / l;
    }
  }
  g.setAttribute('aOffset', new THREE.BufferAttribute(off, 3));
  g.computeBoundingSphere();
  return g;
}

/** Bounding size of a solid in local units. */
const sizeOf = (s: BoxSolid) => s.yTop - s.yBot;

/** Subdivision spacing of a hull surface (local units): fine enough for footprints, bounded triangle count. */
export function hullSpacing(s: BoxSolid): number {
  return Math.max(0.14, sizeOf(s) / 18);
}

// ── Hull (closed solid surface for attaching later wraps) + pick proxy, cached per solid ──
const hullCache = new Map<string, THREE.BufferGeometry>();
const proxyCache = new Map<string, THREE.BufferGeometry>();

/** Closed, subdivided hull surface (position, normal, smooth aOffset) — shared, never disposed. */
export function hullSurface(s: BoxSolid): THREE.BufferGeometry {
  let g = hullCache.get(s.key);
  if (!g) {
    g = toGeometry(frustum(part(s, s.yBot, s.yTop), { bottom: true, top: true, spacing: hullSpacing(s) }), 'smooth');
    hullCache.set(s.key, g);
  }
  return g;
}

/** Coarse closed hull for raycasting and the placement ghost (shared, never disposed). */
export function hullProxyGeometry(s: BoxSolid): THREE.BufferGeometry {
  let g = proxyCache.get(s.key);
  if (!g) {
    g = toGeometry(frustum(part(s, s.yBot, s.yTop), { bottom: true, top: true, spacing: 1e9 }), 'flat');
    proxyCache.set(s.key, g);
  }
  return g;
}

/** Fraction of the height where cone/pyramid boxes open (the tip is the lid). */
const APEX_OPEN_AT = 0.62;
/** Open prisms are drawn with lower walls so the object's top shows above them. */
const PRISM_OPEN_AT = 0.8;
/** Open lid angle (radians around the back hinge). */
const LID_ANGLE = 1.9;

/** Rotates the lid open around the hinge edge a→b; the lid's center swings up (away from the box). */
function hingeTransform(g: THREE.BufferGeometry, a: V, b: V, angle: number, center: V) {
  const axis = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
  const make = (ang: number) =>
    new THREE.Matrix4()
      .makeTranslation(a[0], a[1], a[2])
      .multiply(new THREE.Matrix4().makeRotationAxis(axis, ang))
      .multiply(new THREE.Matrix4().makeTranslation(-a[0], -a[1], -a[2]));
  const c = new THREE.Vector3(...center);
  const up = c.clone().applyMatrix4(make(angle)).y >= c.clone().applyMatrix4(make(-angle)).y;
  const m = make(up ? angle : -angle);
  g.applyMatrix4(m); // rotates position + normal
  const off = g.attributes.aOffset as THREE.BufferAttribute;
  off.applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(m));
  off.needsUpdate = true;
  g.computeBoundingSphere();
}

/**
 * Visible box geometry for a fit. Returns 1–2 geometries (body + open lid), owned by the caller.
 * snug/loose: closed solid. open: lower walls without top (prisms) or without tip (cone/pyramid) + lid hinged
 * open at the back. torn: closed solid with a ragged hole torn out of the top part and a split down one side.
 */
export function boxGeometries(s: BoxSolid, fit: BoxFit, seedKey: string): THREE.BufferGeometry[] {
  const H = sizeOf(s);
  const spacing = Math.max(0.16, H / 12);
  if (fit === 'open') {
    const apex = s.top <= 1e-6;
    const yCut = s.yBot + (apex ? APEX_OPEN_AT : PRISM_OPEN_AT) * H;
    const body = part(s, s.yBot, yCut);
    const out = [toGeometry(frustum(body, { bottom: true, top: false, spacing }), 'flat')];
    const lidF: Frustum = apex ? part(s, yCut, s.yTop) : { ...body, yBot: yCut - 0.02 * H, yTop: yCut, sBot: body.sTop, sTop: body.sTop };
    const lid = toGeometry(frustum(lidF, { bottom: true, top: true, spacing }), 'flat');
    // Hinge on the back edge (the polygon edge furthest toward -z).
    let k = 0;
    let zMin = Infinity;
    for (let i = 0; i < s.poly.length; i++) {
      const z = (ring(body, i, yCut)[2] + ring(body, i + 1, yCut)[2]) / 2;
      if (z < zMin - 1e-9) {
        zMin = z;
        k = i;
      }
    }
    hingeTransform(lid, ring(body, k, yCut), ring(body, k + 1, yCut), LID_ANGLE, [0, yCut, 0]);
    out.push(lid);
    return out;
  }
  if (fit === 'torn') {
    let h = 0x811c9dc5;
    for (let i = 0; i < seedKey.length; i++) h = Math.imul(h ^ seedKey.charCodeAt(i), 0x01000193) >>> 0;
    const r = mulberry32(h);
    const p1 = r() * Math.PI * 2;
    const p2 = r() * Math.PI * 2;
    const split = r() * Math.PI * 2;
    const q = 1 / H; // hash in box-relative units
    const drop = (x: number, y: number, z: number) => {
      const hn = (y - s.yBot) / H;
      const a = Math.atan2(z, x);
      // Hash of the centroid → ragged per-triangle edge.
      const j = Math.abs(Math.sin(x * q * 127.1 + y * q * 311.7 + z * q * 74.7 + p1) * 43758.5453) % 1;
      const edge = 0.62 + 0.1 * Math.sin(a * 3 + p1) + 0.06 * Math.sin(a * 7 + p2) + 0.08 * j;
      if (hn > edge) return true;
      let da = Math.abs(a - split) % (Math.PI * 2);
      if (da > Math.PI) da = Math.PI * 2 - da;
      return hn > 0.3 + 0.1 * j && da < 0.1 + 0.12 * hn + 0.05 * j;
    };
    return [toGeometry(frustum(part(s, s.yBot, s.yTop), { bottom: true, top: true, spacing: H / 16, drop }), 'flat')];
  }
  return [toGeometry(frustum(part(s, s.yBot, s.yTop), { bottom: true, top: true, spacing }), 'flat')];
}

/** Outline (edges) of the closed solid for the placement ghost; owned by the caller. */
export function boxGhostEdges(s: BoxSolid): THREE.BufferGeometry {
  return new THREE.EdgesGeometry(hullProxyGeometry(s), 20);
}
