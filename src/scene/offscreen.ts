// One shared offscreen WebGL renderer for thumbnails and PNG export (avoids many WebGL contexts).
// All textures are canvas-generated or same-origin bundled PNGs → the canvas is never tainted.
import * as THREE from 'three';
import type { ObjectType } from '../../shared/objects';
import type { Gift } from '../../shared/types';
import { opsAsOf } from '../game/visibleOps';
import { GiftRenderer } from './GiftRenderer';
import { LIGHTS } from './wrapMaterial';

let shared: THREE.WebGLRenderer | null = null;
let queue: Promise<unknown> = Promise.resolve();

function renderer(): THREE.WebGLRenderer {
  if (!shared) {
    const canvas = document.createElement('canvas');
    shared = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
    shared.setPixelRatio(1);
    shared.outputColorSpace = THREE.SRGBColorSpace;
    canvas.addEventListener('webglcontextlost', () => {
      shared = null;
    });
  }
  return shared;
}

/** Serialize offscreen jobs (single renderer). */
function enqueue<T>(job: () => Promise<T>): Promise<T> {
  const p = queue.then(job, job);
  queue = p.catch(() => undefined);
  return p;
}

function lightRig(scene: THREE.Scene) {
  scene.add(new THREE.HemisphereLight(LIGHTS.sky, LIGHTS.ground, LIGHTS.hemi));
  const d = new THREE.DirectionalLight(LIGHTS.dirColor, LIGHTS.dir);
  d.position.set(...LIGHTS.dirPos);
  scene.add(d);
}

function fitCamera(width: number, height: number, fill = 0.82, radius = 1): THREE.PerspectiveCamera {
  const fov = 30;
  const cam = new THREE.PerspectiveCamera(fov, width / height, 0.1, 50);
  const halfV = THREE.MathUtils.degToRad(fov / 2);
  const halfH = Math.atan(Math.tan(halfV) * cam.aspect);
  const half = Math.min(halfV, halfH);
  const dist = radius / Math.sin(half) / fill;
  const dir = new THREE.Vector3(0.55, 0.45, 1).normalize();
  cam.position.copy(dir.multiplyScalar(dist));
  cam.lookAt(0, 0, 0);
  return cam;
}

export interface RenderGiftOptions {
  width: number;
  height: number;
  opCount?: number;
  removedIds?: string[];
  background?: string | null;
  /**
   * 'world' (default): real-size order (OBJECT_SCALE) — the camera frames a fixed world radius of 1 (fridge),
   * so smaller gifts render smaller. 'fit': the gift fills the image regardless of its real size.
   */
  scaleMode?: 'world' | 'fit';
}

/** World radius framed by 'world' renders (the largest object, fridge = 1). */
export const WORLD_FRAME_RADIUS = 1;

async function renderToCanvas(
  build: (scene: THREE.Scene) => Promise<GiftRenderer>,
  width: number,
  height: number,
  background: string | null,
  frameRadius: (gr: GiftRenderer) => number = (gr) => gr.radius,
): Promise<HTMLCanvasElement> {
  const w = Math.max(1, Math.min(4096, Math.round(width)));
  const h = Math.max(1, Math.min(4096, Math.round(height)));
  const gl = renderer();
  const scene = new THREE.Scene();
  lightRig(scene);
  const gr = await build(scene);
  gl.setSize(w, h, false);
  if (background) gl.setClearColor(background, 1);
  else gl.setClearColor(0x000000, 0);
  gl.render(scene, fitCamera(w, h, 0.82, frameRadius(gr)));
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  out.getContext('2d')!.drawImage(gl.domElement, 0, 0, w, h);
  gr.dispose();
  return out;
}

/** Renders a gift (optionally as of a snapshot) to a fresh 2D canvas, transparent when background is null. */
export function renderGiftToCanvas(gift: Gift, opts: RenderGiftOptions): Promise<HTMLCanvasElement> {
  return enqueue(() =>
    renderToCanvas(
      async (scene) => {
        const gr = new GiftRenderer(gift.objectType);
        gr.update(opsAsOf(gift, opts.opCount, opts.removedIds));
        await gr.whenReady();
        gr.group.rotation.set(0, -0.35, 0);
        scene.add(gr.group);
        return gr;
      },
      opts.width,
      opts.height,
      opts.background ?? null,
      (gr) => (opts.scaleMode === 'fit' ? gr.radius : Math.max(WORLD_FRAME_RADIUS, gr.radius)),
    ),
  );
}

const thumbCache = new Map<string, Promise<string>>();

/** Cached PNG data URL of a bare object (judge vote list etc.). */
export function objectThumbnailUrl(objectType: ObjectType, size: number): Promise<string> {
  const px = Math.round(size * Math.min(2, typeof devicePixelRatio === 'number' ? devicePixelRatio : 1));
  const key = `${objectType}:${px}`;
  let p = thumbCache.get(key);
  if (!p) {
    p = enqueue(() =>
      renderToCanvas(
        async (scene) => {
          const gr = new GiftRenderer(objectType);
          gr.group.rotation.set(0, -0.35, 0);
          scene.add(gr.group);
          return gr;
        },
        px,
        px,
        null,
      ).then((c) => c.toDataURL('image/png')),
    );
    p.catch(() => thumbCache.delete(key));
    thumbCache.set(key, p);
  }
  return p;
}
