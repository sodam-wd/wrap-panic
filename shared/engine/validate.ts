// Input validation helpers for the authoritative engine.
// Pure functions: no DOM / Node / Workers APIs.
import {
  BOX_FITS,
  BOX_SHAPES,
  BOX_SIZES,
  LIMITS,
  MATERIAL_COLORS,
  PATTERNS,
  PEN_WIDTHS,
  RIBBON_TYPES,
  STICKERS,
  TAPE_TYPES,
  TOOLS,
  type BoxFit,
  type BoxShape,
  type ToolId,
} from '../constants';
import { isValidCellList } from '../surface';
import type { OperationDraft, SurfaceAnchor, Vec3 } from '../types';

const TOOL_IDS: readonly string[] = TOOLS.map((t) => t.id);

export const TOOL_VARIANTS: Record<ToolId, readonly string[]> = {
  paper: ['full', 'patch', 'box'],
  scissors: ['cut'],
  tape: TAPE_TYPES,
  ribbon: RIBBON_TYPES,
  sticker: STICKERS,
  pen: ['draw', 'text'],
};

/**
 * Max |coordinate| of anchors (p/n) in object-local normalized space, and of pen stroke ints (= coord*1000).
 * Ops placed on boxes lie outside the object (radius 1). With real-scale objects the largest is the
 * smallest object (dice) in a level-5 cube: |coord| ≈ 8.82 (+0.02 pen lift) → 10 (~13% margin).
 */
export const COORD_MAX = 10;
export const STROKE_INT_MAX = Math.round(COORD_MAX * 1000);
/** transform.scale range. Above 1 only for ops on box hulls (footprint × hull factor k ≤ ~4.73 for dice in a level-5 box) → 10. */
export const SCALE_MIN = 0.02;
export const SCALE_MAX = 10;

const OP_ID_RE = /^[A-Za-z0-9:_-]{1,64}$/;
// Control / zero-width / bidi characters removed from user text.
const CONTROL_RE = new RegExp('[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u2028-\u202E\u2060-\u206F\uFEFF]', 'g');

export function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function finiteIn(v: unknown, min: number, max: number): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
}

function vec3(v: unknown): Vec3 | null {
  if (!Array.isArray(v) || v.length !== 3) return null;
  if (!v.every((x) => finiteIn(x, -COORD_MAX, COORD_MAX))) return null;
  return [v[0], v[1], v[2]];
}

/** Strip control chars, collapse whitespace, trim and cut to `max` code points. */
export function cleanText(v: unknown, max: number): string {
  if (typeof v !== 'string') return '';
  const s = v.replace(CONTROL_RE, '').replace(/\s+/g, ' ').trim();
  return Array.from(s).slice(0, max).join('');
}

export function cleanNickname(v: unknown): string {
  return cleanText(v, LIMITS.nicknameMax);
}

/**
 * Validate one client-submitted draft. Returns a sanitized copy (unknown fields dropped) or null.
 * Sizes: cells via isValidCellList, stroke ≤ maxStrokePoints xyz triplets, text ≤ penTextMax.
 */
export function validateDraft(d: unknown, giftId: string): OperationDraft | null {
  if (!isObj(d)) return null;
  if (typeof d.id !== 'string' || !OP_ID_RE.test(d.id)) return null;
  if (d.giftId !== giftId) return null;
  if (typeof d.tool !== 'string' || !TOOL_IDS.includes(d.tool)) return null;
  const tool = d.tool as ToolId;
  if (typeof d.variant !== 'string' || !TOOL_VARIANTS[tool].includes(d.variant)) return null;
  const variant = d.variant;

  let surfaceAnchor: SurfaceAnchor | null = null;
  if (d.surfaceAnchor === null || d.surfaceAnchor === undefined) {
    // paper 'full' and 'box' wrap the whole object: anchor optional
    if (!(tool === 'paper' && (variant === 'full' || variant === 'box'))) return null;
  } else {
    if (!isObj(d.surfaceAnchor)) return null;
    const p = vec3(d.surfaceAnchor.p);
    const n = vec3(d.surfaceAnchor.n);
    if (!p || !n) return null;
    surfaceAnchor = { p, n };
  }

  if (!isObj(d.transform)) return null;
  const { rot, scale } = d.transform;
  if (!finiteIn(rot, -100, 100) || !finiteIn(scale, SCALE_MIN, SCALE_MAX)) return null;

  let color: number | null = null;
  if (d.color !== null && d.color !== undefined) {
    if (!Number.isInteger(d.color) || (d.color as number) < 0 || (d.color as number) >= MATERIAL_COLORS.length) return null;
    color = d.color as number;
  }

  let pattern: OperationDraft['pattern'] = null;
  if (d.pattern !== null && d.pattern !== undefined) {
    if (tool !== 'paper' || typeof d.pattern !== 'string' || !(PATTERNS as readonly string[]).includes(d.pattern)) {
      return null;
    }
    pattern = d.pattern as OperationDraft['pattern'];
  }

  if (!isObj(d.geometry)) return null;
  const g = d.geometry;
  if (!isValidCellList(g.cells)) return null;
  const geometry: OperationDraft['geometry'] = { cells: [...g.cells] };

  if (g.stroke !== undefined) {
    if (tool !== 'pen' || variant !== 'draw') return null;
    if (!Array.isArray(g.stroke) || g.stroke.length % 3 !== 0 || g.stroke.length > LIMITS.maxStrokePoints * 3) {
      return null;
    }
    // integers = round(coord * 1000), |v| <= STROKE_INT_MAX; floats rejected
    if (!g.stroke.every((x) => Number.isInteger(x) && Math.abs(x as number) <= STROKE_INT_MAX)) return null;
    geometry.stroke = [...(g.stroke as number[])];
  }
  if (g.text !== undefined) {
    if (tool !== 'pen' || variant !== 'text' || typeof g.text !== 'string') return null;
    if (Array.from(g.text).length > LIMITS.penTextMax) return null;
    geometry.text = cleanText(g.text, LIMITS.penTextMax);
  }
  if (g.width !== undefined) {
    if (tool !== 'pen' || !Number.isInteger(g.width) || (g.width as number) < 0 || (g.width as number) >= PEN_WIDTHS.length) {
      return null;
    }
    geometry.width = g.width as number;
  }
  // Paper 'box': geometry.box required for it and forbidden elsewhere. fit is only the client's
  // prediction here; the authority overwrites it (engine onAction → boxFitFor).
  const isBox = tool === 'paper' && variant === 'box';
  if (g.box !== undefined || isBox) {
    if (!isBox || !isObj(g.box)) return null;
    const { shape, size, fit } = g.box;
    if (typeof shape !== 'string' || !(BOX_SHAPES as readonly string[]).includes(shape)) return null;
    if (!Number.isInteger(size) || !(BOX_SIZES as readonly number[]).includes(size as number)) return null;
    if (typeof fit !== 'string' || !(BOX_FITS as readonly string[]).includes(fit)) return null;
    geometry.box = { shape: shape as BoxShape, size: size as number, fit: fit as BoxFit };
  }

  return {
    id: d.id,
    giftId,
    tool,
    surfaceAnchor,
    transform: { rot, scale },
    color,
    pattern,
    variant,
    geometry,
  };
}

/** mulberry32 step. Returns [value in [0,1), next state]. */
export function rngNext(state: number): [number, number] {
  const s = (state + 0x6d2b79f5) >>> 0;
  let t = s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return [((t ^ (t >>> 14)) >>> 0) / 4294967296, s];
}
