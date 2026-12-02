// Normalized object geometry + deterministic surface samples (shared/surface.ts contract).
// Pure three.js math (no WebGL / DOM) so it runs in node tests.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { OBJECT_IDS, type ObjectType } from '../../../shared/objects';
import { SURFACE_SAMPLES } from '../../../shared/surface';
import type { SurfaceSamples } from '../../game/footprint';
import { MODEL_BUILDERS } from './models';
import { OBJECT_SCALE } from './scale';
import type { BoxFrame } from '../../game/boxGeom';

export interface ObjectData {
  type: ObjectType;
  /** Render parts merged per color (normalized space, fits radius 1, centered). */
  parts: { geometry: THREE.BufferGeometry; color: string }[];
  /** All parts merged (non-indexed): position, normal, aOffset (smooth outward direction for wrap shells). */
  surface: THREE.BufferGeometry;
  samples: SurfaceSamples;
  /** Lowest y of the normalized object (to sit on tables). */
  minY: number;
}

const cache = new Map<ObjectType, ObjectData>();

function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function prepare(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const ng = g.index ? g.toNonIndexed() : g.clone();
  for (const name of Object.keys(ng.attributes)) if (name !== 'position' && name !== 'normal') ng.deleteAttribute(name);
  if (!ng.attributes.normal) ng.computeVertexNormals();
  ng.clearGroups();
  return ng;
}

/** Smooth outward offset direction: average of normals of all vertices sharing a (quantized) position. */
function addOffsetAttribute(g: THREE.BufferGeometry): void {
  const pos = g.attributes.position;
  const nor = g.attributes.normal;
  const sums = new Map<string, [number, number, number]>();
  const key = (i: number) => `${Math.round(pos.getX(i) * 1e4)},${Math.round(pos.getY(i) * 1e4)},${Math.round(pos.getZ(i) * 1e4)}`;
  for (let i = 0; i < pos.count; i++) {
    const k = key(i);
    const s = sums.get(k) ?? [0, 0, 0];
    s[0] += nor.getX(i);
    s[1] += nor.getY(i);
    s[2] += nor.getZ(i);
    sums.set(k, s);
  }
  const out = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const s = sums.get(key(i))!;
    const l = Math.hypot(s[0], s[1], s[2]);
    if (l > 1e-6) {
      out[i * 3] = s[0] / l;
      out[i * 3 + 1] = s[1] / l;
      out[i * 3 + 2] = s[2] / l;
    } else {
      out[i * 3] = nor.getX(i);
      out[i * 3 + 1] = nor.getY(i);
      out[i * 3 + 2] = nor.getZ(i);
    }
  }
  g.setAttribute('aOffset', new THREE.BufferAttribute(out, 3));
}

function sampleSurface(g: THREE.BufferGeometry, seed: number): SurfaceSamples {
  const pos = g.attributes.position;
  const nor = g.attributes.normal;
  const triCount = pos.count / 3;
  const cum = new Float64Array(triCount);
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  let total = 0;
  for (let t = 0; t < triCount; t++) {
    a.fromBufferAttribute(pos, t * 3);
    b.fromBufferAttribute(pos, t * 3 + 1);
    c.fromBufferAttribute(pos, t * 3 + 2);
    total += b.sub(a).cross(c.sub(a)).length() / 2;
    cum[t] = total;
  }
  const rng = mulberry32(seed);
  const positions = new Float32Array(SURFACE_SAMPLES * 3);
  const normals = new Float32Array(SURFACE_SAMPLES * 3);
  const na = new THREE.Vector3();
  const nb = new THREE.Vector3();
  const nc = new THREE.Vector3();
  for (let i = 0; i < SURFACE_SAMPLES; i++) {
    // Stratified by area: one sample per equal-area stratum → uniform and well spread.
    const target = ((i + rng()) / SURFACE_SAMPLES) * total;
    let lo = 0;
    let hi = triCount - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] < target) lo = mid + 1;
      else hi = mid;
    }
    const t = lo;
    let r1 = rng();
    let r2 = rng();
    if (r1 + r2 > 1) {
      r1 = 1 - r1;
      r2 = 1 - r2;
    }
    const w0 = 1 - r1 - r2;
    a.fromBufferAttribute(pos, t * 3);
    b.fromBufferAttribute(pos, t * 3 + 1);
    c.fromBufferAttribute(pos, t * 3 + 2);
    na.fromBufferAttribute(nor, t * 3);
    nb.fromBufferAttribute(nor, t * 3 + 1);
    nc.fromBufferAttribute(nor, t * 3 + 2);
    const p = a.multiplyScalar(w0).add(b.multiplyScalar(r1)).add(c.multiplyScalar(r2));
    const n = na.multiplyScalar(w0).add(nb.multiplyScalar(r1)).add(nc.multiplyScalar(r2)).normalize();
    positions.set([p.x, p.y, p.z], i * 3);
    normals.set([n.x, n.y, n.z], i * 3);
  }
  return { positions, normals };
}

export function getObjectData(type: ObjectType): ObjectData {
  const hit = cache.get(type);
  if (hit) return hit;
  const builder = MODEL_BUILDERS[type] ?? MODEL_BUILDERS.giftbox;
  const raw = builder().map((p) => ({ geo: prepare(p.geo), color: p.color }));

  const box = new THREE.Box3();
  for (const p of raw) {
    p.geo.computeBoundingBox();
    box.union(p.geo.boundingBox!);
  }
  const center = box.getCenter(new THREE.Vector3());
  let maxD = 0;
  const v = new THREE.Vector3();
  for (const p of raw) {
    const pos = p.geo.attributes.position;
    for (let i = 0; i < pos.count; i++) maxD = Math.max(maxD, v.fromBufferAttribute(pos, i).distanceTo(center));
  }
  const s = maxD > 0 ? 1 / maxD : 1;
  for (const p of raw) {
    p.geo.translate(-center.x, -center.y, -center.z);
    p.geo.scale(s, s, s);
  }

  const byColor = new Map<string, THREE.BufferGeometry[]>();
  for (const p of raw) byColor.set(p.color, [...(byColor.get(p.color) ?? []), p.geo]);
  const parts = [...byColor.entries()].map(([color, geos]) => ({ geometry: mergeGeometries(geos, false)!, color }));
  for (const p of parts) p.geometry.computeBoundingSphere();

  const surface = mergeGeometries(
    raw.map((p) => p.geo),
    false,
  )!;
  addOffsetAttribute(surface);
  surface.computeBoundingBox();
  surface.computeBoundingSphere();

  const data: ObjectData = {
    type,
    parts,
    surface,
    samples: sampleSurface(surface, fnv1a(`wrap-panic:${type}`)),
    minY: surface.boundingBox!.min.y,
  };
  cache.set(type, data);
  return data;
}

/** Exactly SURFACE_SAMPLES object-local points (area-uniform, seeded); identical every run. */
export function getSurfaceSamples(type: ObjectType): SurfaceSamples {
  return getObjectData(type).samples;
}

export function allObjectTypes(): readonly ObjectType[] {
  return OBJECT_IDS;
}

/** Where boxes sit for this object: world scale (OBJECT_SCALE) and floor = lowest local y. */
export function getBoxFrame(type: ObjectType): BoxFrame {
  return { scale: OBJECT_SCALE[type] ?? 1, floorY: getObjectData(type).minY };
}
