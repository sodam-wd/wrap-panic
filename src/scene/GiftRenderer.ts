// Imperative renderer for one gift: the original object (never modified) + wrap layers from operations.
// Incremental: per-op meshes are cached by op id; later scissors only update uniforms.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MATERIAL_COLORS, PEN_WIDTHS, type PatternId, type StickerId, type TapeType } from '../../shared/constants';
import type { ObjectType } from '../../shared/objects';
import type { Operation, Vec3 } from '../../shared/types';
import { TAPE_HALF_WIDTH, RIBBON_HALF_WIDTH, tangentFrame, normalize, cross } from '../game/footprint';
import { STROKE_SCALE, footprintForOp } from '../game/opBuilder';
import { resolveLayers, type RenderLayer } from '../game/visibleOps';
import { getObjectData, type ObjectData } from './objects/surface';
import { loadStickerTexture, patternTexture, stickerTextureIfReady, tapeTexture, textTexture } from './textures';
import { MAX_CUTS, WrapMode, WrapShape, createWrapMaterial, lambert } from './wrapMaterial';

const BASE_OFFSET = 0.009;
const LAYER_STEP = 0.0007;
const MAX_LAYER_STEPS = 30;

interface Entry {
  op: Operation;
  root: THREE.Group;
  shell: THREE.Mesh | null;
  extra: THREE.Object3D | null; // bow / pen tube (hidden when mostly cut)
  ownGeometries: THREE.BufferGeometry[];
  ownMaterials: THREE.Material[];
}

const v3 = (a: Vec3) => new THREE.Vector3(a[0], a[1], a[2]);
const colorOf = (i: number | null) => MATERIAL_COLORS[i ?? 0] ?? MATERIAL_COLORS[0];

/** Triangles of the shell near a footprint (keeps patches/decals cheap to draw). */
function subShell(surface: THREE.BufferGeometry, keep: (x: number, y: number, z: number) => boolean): THREE.BufferGeometry {
  const pos = surface.attributes.position.array as Float32Array;
  const nor = surface.attributes.normal.array as Float32Array;
  const off = surface.attributes.aOffset.array as Float32Array;
  const tris: number[] = [];
  for (let t = 0; t < pos.length / 9; t++) {
    const b = t * 9;
    if (keep(pos[b], pos[b + 1], pos[b + 2]) || keep(pos[b + 3], pos[b + 4], pos[b + 5]) || keep(pos[b + 6], pos[b + 7], pos[b + 8])) tris.push(t);
  }
  const P = new Float32Array(tris.length * 9);
  const N = new Float32Array(tris.length * 9);
  const O = new Float32Array(tris.length * 9);
  tris.forEach((t, i) => {
    P.set(pos.subarray(t * 9, t * 9 + 9), i * 9);
    N.set(nor.subarray(t * 9, t * 9 + 9), i * 9);
    O.set(off.subarray(t * 9, t * 9 + 9), i * 9);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  g.setAttribute('aOffset', new THREE.BufferAttribute(O, 3));
  g.computeBoundingSphere();
  return g;
}

function frameMatrix(p: Vec3, n: Vec3, rot: number, lift: number): THREE.Matrix4 {
  const { t, b } = tangentFrame(n, rot);
  const nn = normalize(n);
  const m = new THREE.Matrix4().makeBasis(v3(t), v3(b), v3(nn));
  m.setPosition(p[0] + nn[0] * lift, p[1] + nn[1] * lift, p[2] + nn[2] * lift);
  return m;
}

/** Bow geometry in a local frame (X = tangent, Y = bitangent, Z = normal). */
function bowGeometry(variant: string, s: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry) => {
    const ng = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(ng.attributes)) if (k !== 'position' && k !== 'normal') ng.deleteAttribute(k);
    parts.push(ng);
  };
  const k = s / 0.5;
  if (variant === 'butterfly') {
    for (const side of [-1, 1]) {
      const loop = new THREE.TorusGeometry(0.12 * k, 0.035 * k, 6, 16);
      loop.scale(1.35, 0.75, 1);
      loop.rotateY(side * 0.35);
      loop.translate(side * 0.15 * k, 0, 0.09 * k);
      add(loop);
      const tail = new THREE.BoxGeometry(0.06 * k, 0.24 * k, 0.015 * k);
      tail.rotateZ(side * 0.45);
      tail.translate(side * 0.07 * k, -0.15 * k, 0.03 * k);
      add(tail);
    }
    add(new THREE.SphereGeometry(0.055 * k, 8, 6).translate(0, 0, 0.06 * k));
  } else if (variant === 'flower') {
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const loop = new THREE.TorusGeometry(0.09 * k, 0.03 * k, 6, 12);
      loop.scale(1.4, 0.7, 1);
      loop.rotateX(Math.PI / 2 - 0.5);
      loop.rotateZ(a);
      loop.translate(Math.cos(a) * 0.12 * k, Math.sin(a) * 0.12 * k, 0.06 * k);
      add(loop);
    }
    add(new THREE.SphereGeometry(0.06 * k, 8, 6).translate(0, 0, 0.08 * k));
  } else {
    // curling: springy ribbons spiralling out
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const pts: THREE.Vector3[] = [];
      for (let j = 0; j <= 16; j++) {
        const u = j / 16;
        const r = 0.04 * k + u * 0.22 * k;
        const spin = a + u * 1.2;
        pts.push(new THREE.Vector3(Math.cos(spin) * r + Math.cos(u * 18) * 0.025 * k, Math.sin(spin) * r + Math.sin(u * 18) * 0.025 * k, 0.04 * k + Math.sin(u * Math.PI) * 0.12 * k));
      }
      add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.014 * k, 5, false));
    }
    add(new THREE.SphereGeometry(0.05 * k, 8, 6).translate(0, 0, 0.04 * k));
  }
  const g = mergeGeometries(parts, false)!;
  g.computeBoundingSphere();
  return g;
}

function penGeometry(op: Operation): THREE.BufferGeometry | null {
  const s = op.geometry.stroke ?? [];
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i + 2 < s.length; i += 3) pts.push(new THREE.Vector3(s[i], s[i + 1], s[i + 2]).divideScalar(STROKE_SCALE));
  if (!pts.length) return null;
  const r = (PEN_WIDTHS[op.geometry.width ?? 1] ?? PEN_WIDTHS[1]) / 1000 / 2;
  if (pts.length === 1) return new THREE.SphereGeometry(r * 1.2, 8, 6).translate(pts[0].x, pts[0].y, pts[0].z);
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  const g = new THREE.TubeGeometry(curve, Math.min(400, pts.length * 3), r, 6, false);
  const caps = [pts[0], pts[pts.length - 1]].map((p) => {
    const c = new THREE.SphereGeometry(r, 8, 6).toNonIndexed();
    c.deleteAttribute('uv');
    return c.translate(p.x, p.y, p.z);
  });
  const tg = g.toNonIndexed();
  tg.deleteAttribute('uv');
  return mergeGeometries([tg, ...caps], false);
}

export class GiftRenderer {
  readonly group = new THREE.Group();
  /** Meshes of the original object, for raycasting. */
  readonly pickables: THREE.Mesh[] = [];
  private data: ObjectData;
  private objectRoot = new THREE.Group();
  private wrapRoot = new THREE.Group();
  private entries = new Map<string, Entry>();
  private pendingTextures = new Set<Promise<unknown>>();
  private disposed = false;
  onChange: (() => void) | null = null;

  constructor(
    public objectType: ObjectType,
    private castShadow = false,
  ) {
    this.data = getObjectData(objectType);
    this.group.add(this.objectRoot, this.wrapRoot);
    this.buildObject();
  }

  private buildObject() {
    for (const part of this.data.parts) {
      const mesh = new THREE.Mesh(part.geometry, lambert(part.color));
      mesh.castShadow = this.castShadow;
      mesh.receiveShadow = false;
      this.objectRoot.add(mesh);
      this.pickables.push(mesh);
    }
  }

  get minY(): number {
    return this.data.minY;
  }

  /** Waits until all textures needed by the current ops are loaded (for offscreen export). */
  async whenReady(): Promise<void> {
    while (this.pendingTextures.size) await Promise.allSettled([...this.pendingTextures]);
  }

  /** ops: already sliced/ordered (see opsAsOf); pending drafts may be appended at the end. */
  update(ops: Operation[]): void {
    if (this.disposed) return;
    const layers = resolveLayers(ops);
    const live = new Set<string>();
    for (const L of layers) {
      live.add(L.op.id);
      let e = this.entries.get(L.op.id);
      if (e && e.op !== L.op && JSON.stringify(e.op) !== JSON.stringify(L.op)) {
        this.removeEntry(e);
        e = undefined;
      }
      if (!e) {
        e = this.createEntry(L.op);
        this.entries.set(L.op.id, e);
        this.wrapRoot.add(e.root);
      }
      this.applyLayer(e, L);
    }
    for (const [id, e] of this.entries) if (!live.has(id)) this.removeEntry(e);
  }

  private removeEntry(e: Entry) {
    this.wrapRoot.remove(e.root);
    for (const g of e.ownGeometries) g.dispose();
    for (const m of e.ownMaterials) m.dispose();
    this.entries.delete(e.op.id);
  }

  private applyLayer(e: Entry, L: RenderLayer) {
    const order = 10 + L.layer;
    if (e.shell) {
      const mat = e.shell.material as ReturnType<typeof createWrapMaterial>;
      const u = mat.uniforms;
      u.uOffset.value = BASE_OFFSET + Math.min(L.layer, MAX_LAYER_STEPS) * LAYER_STEP;
      const cuts = L.cutsAfter.slice(-MAX_CUTS);
      u.uCutCount.value = cuts.length;
      cuts.forEach((c, i) => {
        const a = c.surfaceAnchor;
        if (!a) {
          u.uCuts.value[i].set(0, 0, 0, 0);
          return;
        }
        u.uCuts.value[i].set(a.p[0], a.p[1], a.p[2], c.transform.scale);
        u.uCutN.value[i].set(a.n[0], a.n[1], a.n[2]);
      });
      e.shell.renderOrder = order;
    }
    if (e.extra) {
      e.extra.visible = L.cutFraction < 0.5;
      e.extra.renderOrder = order;
    }
  }

  private createEntry(op: Operation): Entry {
    const e: Entry = { op, root: new THREE.Group(), shell: null, extra: null, ownGeometries: [], ownMaterials: [] };
    const surface = this.data.surface;
    const a = op.surfaceAnchor;
    const makeShell = (geo: THREE.BufferGeometry, transparent = false) => {
      const mat = createWrapMaterial(transparent);
      e.ownMaterials.push(mat);
      if (geo !== surface) e.ownGeometries.push(geo);
      const mesh = new THREE.Mesh(geo, mat);
      e.root.add(mesh);
      e.shell = mesh;
      return mat.uniforms;
    };
    const near = (p: Vec3, r: number) => (x: number, y: number, z: number) => (x - p[0]) ** 2 + (y - p[1]) ** 2 + (z - p[2]) ** 2 <= r * r;
    const setFrame = (u: ReturnType<typeof makeShell>, rot: number) => {
      if (!a) return;
      const { t, b } = tangentFrame(a.n, rot);
      u.uP.value.set(...a.p);
      u.uNa.value.set(...normalize(a.n));
      u.uT.value.set(...t);
      u.uB.value.set(...b);
    };

    switch (op.tool) {
      case 'paper': {
        const full = op.variant === 'full' || !a;
        const u = makeShell(full ? surface : subShell(surface, near(a!.p, op.transform.scale + 0.2)));
        u.uMode.value = WrapMode.pattern;
        u.uShape.value = full ? WrapShape.all : WrapShape.circle;
        u.uR.value = op.transform.scale;
        setFrame(u, op.transform.rot);
        const tex = patternTexture((op.pattern ?? 'plain') as PatternId, op.color ?? 0);
        u.uMap.value = tex;
        u.uHasMap.value = !!tex;
        u.uColor.value.set(tex ? '#ffffff' : colorOf(op.color));
        break;
      }
      case 'tape': {
        if (!a) break;
        const half = op.transform.scale;
        const clear = op.variant === 'clear';
        const u = makeShell(subShell(surface, near(a.p, Math.hypot(half, TAPE_HALF_WIDTH) + 0.2)), clear);
        u.uMode.value = WrapMode.tape;
        u.uShape.value = WrapShape.rect;
        u.uHalf.value.set(half, TAPE_HALF_WIDTH);
        setFrame(u, op.transform.rot);
        const tex = tapeTexture(op.variant as TapeType);
        u.uMap.value = tex;
        u.uHasMap.value = !!tex;
        u.uColor.value.set(clear ? '#F4FAFF' : op.variant === 'masking' && op.color === null ? '#EAD9B5' : colorOf(op.color));
        u.uOpacity.value = clear ? 0.38 : 1;
        break;
      }
      case 'ribbon': {
        if (!a) break;
        if (op.variant === 'band') {
          const fp = footprintForOp(op);
          const planeN = fp.kind === 'band' ? fp.planeN : normalize(cross(a.n, tangentFrame(a.n, op.transform.rot).t));
          const u = makeShell(subShell(surface, (x, y, z) => Math.abs((x - a.p[0]) * planeN[0] + (y - a.p[1]) * planeN[1] + (z - a.p[2]) * planeN[2]) <= RIBBON_HALF_WIDTH + 0.12));
          u.uMode.value = WrapMode.band;
          u.uShape.value = WrapShape.band;
          u.uHalf.value.set(1, RIBBON_HALF_WIDTH);
          setFrame(u, op.transform.rot);
          u.uColor.value.set(colorOf(op.color));
        } else {
          const g = bowGeometry(op.variant, op.transform.scale);
          e.ownGeometries.push(g);
          const mesh = new THREE.Mesh(g, lambert(colorOf(op.color), false));
          mesh.castShadow = this.castShadow;
          mesh.applyMatrix4(frameMatrix(a.p, a.n, op.transform.rot, 0.006));
          e.root.add(mesh);
          e.extra = mesh;
        }
        break;
      }
      case 'sticker': {
        if (!a) break;
        const s = op.transform.scale;
        const u = makeShell(subShell(surface, near(a.p, s + 0.2)));
        u.uMode.value = WrapMode.decal;
        u.uShape.value = WrapShape.all;
        setFrame(u, op.transform.rot);
        u.uColor.value.set('#ffffff');
        const id = op.variant as StickerId;
        const apply = (aspect: number, tex: THREE.Texture) => {
          u.uMap.value = tex;
          u.uHasMap.value = true;
          u.uHalf.value.set(s / 2, s / 2 / Math.max(0.2, aspect));
          this.onChange?.();
        };
        const ready = stickerTextureIfReady(id);
        if (ready) apply(ready.aspect, ready.texture);
        else if (typeof document !== 'undefined') {
          u.uHalf.value.set(s / 2, s / 2);
          const p = loadStickerTexture(id)
            .then((lt) => {
              if (!this.disposed) apply(lt.aspect, lt.texture);
            })
            .catch(() => undefined)
            .finally(() => this.pendingTextures.delete(p));
          this.pendingTextures.add(p);
        }
        break;
      }
      case 'pen': {
        if (op.variant === 'text') {
          if (!a || !op.geometry.text) break;
          const s = op.transform.scale;
          const lt = textTexture(op.geometry.text, op.color ?? 15);
          const aspect = lt?.aspect ?? 4;
          const halfW = Math.min(0.7, s * 0.2 * aspect);
          const halfH = halfW / aspect;
          const u = makeShell(subShell(surface, near(a.p, halfW + 0.2)));
          u.uMode.value = WrapMode.decal;
          u.uShape.value = WrapShape.all;
          setFrame(u, op.transform.rot);
          u.uMap.value = lt?.texture ?? null;
          u.uHasMap.value = !!lt;
          u.uHalf.value.set(halfW, halfH);
          u.uColor.value.set('#ffffff');
        } else {
          const g = penGeometry(op);
          if (!g) break;
          e.ownGeometries.push(g);
          const mesh = new THREE.Mesh(g, lambert(colorOf(op.color), false));
          e.root.add(mesh);
          e.extra = mesh;
        }
        break;
      }
      default:
        break;
    }
    return e;
  }

  dispose(): void {
    this.disposed = true;
    for (const e of [...this.entries.values()]) this.removeEntry(e);
    this.group.removeFromParent();
  }
}
