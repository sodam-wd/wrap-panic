// Canvas-generated textures (no image files except the approved sticker PNGs via assetUrl).
// All textures are cached and shared; never dispose them per gift.
import * as THREE from 'three';
import { MATERIAL_COLORS, type PatternId, type StickerId, type TapeType } from '../../shared/constants';
import { assetUrl } from '../assets';

const hasDom = typeof document !== 'undefined';

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function luminance(hex: string): number {
  const c = new THREE.Color(hex);
  return 0.299 * c.r + 0.587 * c.g + 0.114 * c.b;
}

function canvasTexture(c: HTMLCanvasElement, repeat: boolean): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 2;
  t.needsUpdate = true;
  return t;
}

function heart(ctx: CanvasRenderingContext2D, x: number, y: number, s: number) {
  ctx.beginPath();
  ctx.moveTo(x, y + s * 0.35);
  ctx.bezierCurveTo(x - s, y - s * 0.4, x - s * 0.4, y - s * 1.1, x, y - s * 0.45);
  ctx.bezierCurveTo(x + s * 0.4, y - s * 1.1, x + s, y - s * 0.4, x, y + s * 0.35);
  ctx.fill();
}
function star(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 === 0 ? r : r * 0.45;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath();
  ctx.fill();
}
function flower(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, center: string) {
  for (let i = 0; i < 5; i++) {
    const a = (i * Math.PI * 2) / 5;
    ctx.beginPath();
    ctx.arc(x + Math.cos(a) * r * 0.55, y + Math.sin(a) * r * 0.55, r * 0.45, 0, Math.PI * 2);
    ctx.fill();
  }
  const prev = ctx.fillStyle;
  ctx.fillStyle = center;
  ctx.beginPath();
  ctx.arc(x, y, r * 0.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = prev;
}

const patternCache = new Map<string, THREE.Texture>();

/** Tileable pattern texture (8 patterns × 16 colors), 128px. */
export function patternTexture(pattern: PatternId, colorIndex: number): THREE.Texture | null {
  if (!hasDom) return null;
  const key = `${pattern}:${colorIndex}`;
  const hit = patternCache.get(key);
  if (hit) return hit;
  const S = 128;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d')!;
  const bg = MATERIAL_COLORS[colorIndex] ?? MATERIAL_COLORS[0];
  const light = luminance(bg) > 0.78;
  const motif = light ? 'rgba(81,77,72,0.38)' : 'rgba(255,248,235,0.85)';
  const accent = light ? '#F38B9D' : '#F5D36D';
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, S, S);
  ctx.fillStyle = motif;
  ctx.strokeStyle = motif;
  switch (pattern) {
    case 'plain':
      ctx.fillStyle = light ? 'rgba(81,77,72,0.04)' : 'rgba(255,255,255,0.05)';
      ctx.fillRect(0, 0, S, S / 2);
      break;
    case 'stripe':
      ctx.lineWidth = 14;
      for (let i = -S; i <= S * 2; i += 42) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i + S, S);
        ctx.stroke();
      }
      break;
    case 'dot':
      for (const [x, y] of [[32, 32], [96, 96], [96, 32], [32, 96]] as const) {
        ctx.beginPath();
        ctx.arc(x, y, (x + y) % 128 === 0 ? 13 : 9, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    case 'check':
      ctx.fillStyle = light ? 'rgba(81,77,72,0.16)' : 'rgba(255,248,235,0.4)';
      ctx.fillRect(0, 0, S / 2, S);
      ctx.fillRect(0, 0, S, S / 2);
      break;
    case 'heart':
      heart(ctx, 32, 36, 18);
      heart(ctx, 96, 100, 18);
      break;
    case 'star':
      star(ctx, 34, 34, 20);
      star(ctx, 98, 98, 20);
      ctx.fillStyle = accent;
      star(ctx, 98, 30, 8);
      star(ctx, 30, 98, 8);
      break;
    case 'flower':
      flower(ctx, 34, 34, 26, accent);
      flower(ctx, 98, 98, 26, accent);
      break;
    case 'wave':
      ctx.lineWidth = 8;
      for (let row = 0; row < 3; row++) {
        ctx.beginPath();
        for (let x = 0; x <= S; x += 4) ctx.lineTo(x, 22 + row * 42 + Math.sin((x / S) * Math.PI * 2) * 9);
        ctx.stroke();
      }
      break;
  }
  const t = canvasTexture(c, true);
  patternCache.set(key, t);
  return t;
}

const tapeCache = new Map<TapeType, THREE.Texture>();

/** Greyscale tape texture (multiplied by tape color in the shader). u = length, v = width. */
export function tapeTexture(type: TapeType): THREE.Texture | null {
  if (!hasDom) return null;
  const hit = tapeCache.get(type);
  if (hit) return hit;
  const c = makeCanvas(256, 64);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 256, 64);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  if (type === 'masking') {
    for (let i = 0; i < 260; i++) {
      ctx.fillStyle = `rgba(150,120,80,${0.05 + rnd() * 0.08})`;
      ctx.fillRect(rnd() * 256, rnd() * 64, 6 + rnd() * 18, 1);
    }
    // torn ends
    ctx.clearRect(0, 0, 3, 64);
  } else if (type === 'glitter') {
    for (let i = 0; i < 420; i++) {
      const v = 180 + Math.floor(rnd() * 75);
      ctx.fillStyle = `rgba(${v},${v},${v},1)`;
      ctx.fillRect(rnd() * 256, rnd() * 64, 2, 2);
    }
    for (let i = 0; i < 60; i++) {
      ctx.fillStyle = 'rgba(255,255,255,1)';
      ctx.fillRect(rnd() * 256, rnd() * 64, 3, 3);
    }
    ctx.globalCompositeOperation = 'multiply';
    for (let i = 0; i < 200; i++) {
      ctx.fillStyle = 'rgba(200,200,200,1)';
      ctx.fillRect(rnd() * 256, rnd() * 64, 2, 2);
    }
    ctx.globalCompositeOperation = 'source-over';
  } else if (type === 'clear') {
    ctx.fillStyle = 'rgba(200,220,235,0.5)';
    ctx.fillRect(0, 6, 256, 4);
  } else {
    ctx.fillStyle = 'rgba(0,0,0,0.06)';
    ctx.fillRect(0, 0, 256, 6);
    ctx.fillRect(0, 58, 256, 6);
  }
  const t = canvasTexture(c, true);
  tapeCache.set(type, t);
  return t;
}

export interface LoadedTexture {
  texture: THREE.Texture;
  aspect: number; // width / height
}

const stickerCache = new Map<StickerId, Promise<LoadedTexture>>();
const stickerReady = new Map<StickerId, LoadedTexture>();

/** Approved sticker PNG (same-origin bundled asset → CORS-safe for PNG export). */
export function loadStickerTexture(id: StickerId): Promise<LoadedTexture> {
  const hit = stickerCache.get(id);
  if (hit) return hit;
  const p = new Promise<LoadedTexture>((resolve, reject) => {
    new THREE.TextureLoader().load(
      assetUrl(id),
      (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 4;
        const img = tex.image as { width: number; height: number };
        const lt = { texture: tex, aspect: img.width / Math.max(1, img.height) };
        stickerReady.set(id, lt);
        resolve(lt);
      },
      undefined,
      (e) => reject(e),
    );
  });
  stickerCache.set(id, p);
  return p;
}
export function stickerTextureIfReady(id: StickerId): LoadedTexture | null {
  return stickerReady.get(id) ?? null;
}

const textCache = new Map<string, LoadedTexture>();

/** Pen text decal (drawn on canvas, never interpreted as HTML). */
export function textTexture(text: string, colorIndex: number): LoadedTexture | null {
  if (!hasDom) return null;
  const key = `${colorIndex}:${text}`;
  const hit = textCache.get(key);
  if (hit) return hit;
  const H = 128;
  const font = `bold 88px "Pretendard", "Apple SD Gothic Neo", "Malgun Gothic", system-ui, sans-serif`;
  const probe = makeCanvas(8, 8).getContext('2d')!;
  probe.font = font;
  const w = Math.min(2048, Math.max(H, Math.ceil(probe.measureText(text).width + 40)));
  const c = makeCanvas(w, H);
  const ctx = c.getContext('2d')!;
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 12;
  ctx.strokeStyle = 'rgba(255,248,235,0.9)';
  ctx.strokeText(text, w / 2, H / 2 + 4);
  ctx.fillStyle = MATERIAL_COLORS[colorIndex] ?? '#514D48';
  ctx.fillText(text, w / 2, H / 2 + 4);
  const lt = { texture: canvasTexture(c, false), aspect: w / H };
  if (textCache.size > 200) textCache.clear();
  textCache.set(key, lt);
  return lt;
}

const labelCache = new Map<string, THREE.Texture>();
/** Big label (station numbers etc.) on transparent background. */
export function labelTexture(text: string, color: string, bg: string | null = null): THREE.Texture | null {
  if (!hasDom) return null;
  const key = `${text}|${color}|${bg}`;
  const hit = labelCache.get(key);
  if (hit) return hit;
  const c = makeCanvas(128, 128);
  const ctx = c.getContext('2d')!;
  if (bg) {
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(64, 64, 58, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = color;
  ctx.font = `bold 84px "Barlow Condensed", "Lilita One", system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 64, 70);
  const t = canvasTexture(c, false);
  labelCache.set(key, t);
  return t;
}

let tileTex: THREE.Texture | null = null;
/** Beige floor tiles. */
export function tileTexture(): THREE.Texture | null {
  if (!hasDom) return null;
  if (tileTex) return tileTex;
  const c = makeCanvas(128, 128);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#F0E9DD';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = '#E6DccD';
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillRect(64, 64, 64, 64);
  ctx.strokeStyle = 'rgba(81,77,72,0.08)';
  ctx.lineWidth = 2;
  ctx.strokeRect(0, 0, 64, 64);
  ctx.strokeRect(64, 64, 64, 64);
  tileTex = canvasTexture(c, true);
  return tileTex;
}
