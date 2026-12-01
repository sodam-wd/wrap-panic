// Tool input → OperationDraft (shared/types.ts). Pure (no three/DOM) so it is unit-testable in node.
import { LIMITS, MATERIAL_COLORS, PATTERNS, PEN_WIDTHS, RIBBON_TYPES, STICKERS, TAPE_TYPES } from '../../shared/constants';
import { MIN_VALID_CELLS, SURFACE_SAMPLES } from '../../shared/surface';
import type { Operation, OperationDraft, SurfaceAnchor, Vec3 } from '../../shared/types';
import {
  PEN_CELL_RADIUS,
  PEN_TEXT_SCALE,
  RIBBON_HALF_WIDTH,
  RIBBON_SCALE,
  SCALE_MAX,
  SCALE_MIN,
  TAPE_DEFAULT_HALF_LENGTH,
  TAPE_HALF_WIDTH,
  TAPE_MAX_HALF_LENGTH,
  TAPE_MIN_HALF_LENGTH,
  cellsForFootprint,
  clamp,
  cross,
  normalize,
  q3,
  rotForDirection,
  sub,
  tangentFrame,
  type Footprint,
  type SurfaceSamples,
} from './footprint';
import { TOOL_SIZE_RANGES, type ToolOptions } from './toolOptions';

export interface SurfaceHit {
  p: Vec3; // object-local
  n: Vec3; // object-local unit normal
}

/** Op id generator: `${myId}:${counter}`, counter starts at Date.now() so ids stay unique across reloads. */
export function createOpIdGenerator(myId: string, start = Date.now()): () => string {
  let n = Math.floor(start);
  return () => `${myId}:${n++}`;
}

const colorIdx = (c: number) => clamp(Math.round(Number.isFinite(c) ? c : 0), 0, MATERIAL_COLORS.length - 1);
const qVec = (v: Vec3): Vec3 => [q3(v[0]), q3(v[1]), q3(v[2])];
const qAnchor = (h: SurfaceHit): SurfaceAnchor => ({ p: qVec(h.p), n: qVec(normalize(h.n)) });
const qScale = (s: number) => q3(clamp(Number.isFinite(s) ? s : 0.3, SCALE_MIN, SCALE_MAX));
const qRot = (r: number) => q3(Number.isFinite(r) ? ((r % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) : 0);

/** Footprint geometry for an operation (same shape the renderer draws). */
export function footprintForOp(op: Pick<Operation, 'tool' | 'variant' | 'surfaceAnchor' | 'transform' | 'geometry'>): Footprint {
  const a = op.surfaceAnchor;
  if (op.tool === 'paper' && op.variant === 'full') return { kind: 'all' };
  if (op.tool === 'pen' && op.variant === 'draw') {
    const s = op.geometry.stroke ?? [];
    const points: Vec3[] = [];
    for (let i = 0; i + 2 < s.length; i += 3) points.push([s[i] / STROKE_SCALE, s[i + 1] / STROKE_SCALE, s[i + 2] / STROKE_SCALE]);
    const w = (PEN_WIDTHS[op.geometry.width ?? 1] ?? PEN_WIDTHS[1]) / 1000;
    return { kind: 'stroke', points, r: Math.max(PEN_CELL_RADIUS, w) };
  }
  if (!a) return { kind: 'circle', p: [0, 0, 0], n: [0, 0, 1], r: 0 };
  const { t } = tangentFrame(a.n, op.transform.rot);
  const scale = op.transform.scale;
  switch (op.tool) {
    case 'tape':
      return { kind: 'rect', p: a.p, n: a.n, d: t, halfLen: scale, halfWid: TAPE_HALF_WIDTH };
    case 'ribbon':
      if (op.variant === 'band') return { kind: 'band', p: a.p, planeN: normalize(cross(a.n, t)), halfWid: RIBBON_HALF_WIDTH };
      return { kind: 'circle', p: a.p, n: a.n, r: scale * 0.5 };
    case 'sticker':
      return { kind: 'circle', p: a.p, n: a.n, r: scale * 0.45 };
    case 'pen':
      return { kind: 'circle', p: a.p, n: a.n, r: scale * 0.45 };
    default: // paper patch, scissors
      return { kind: 'circle', p: a.p, n: a.n, r: scale };
  }
}

function finish(samples: SurfaceSamples, draft: OperationDraft): OperationDraft {
  draft.geometry.cells = cellsForFootprint(samples, footprintForOp(draft), MIN_VALID_CELLS);
  return draft;
}

export interface BuildCtx {
  giftId: string;
  samples: SurfaceSamples;
  nextId: () => string;
}

/** Paper 'full' wraps the whole object (cells = all samples). */
export function buildPaperFull(ctx: BuildCtx, o: ToolOptions['paper']): OperationDraft {
  return {
    id: ctx.nextId(),
    giftId: ctx.giftId,
    tool: 'paper',
    surfaceAnchor: null,
    transform: { rot: 0, scale: 1 },
    color: colorIdx(o.color),
    pattern: (PATTERNS as readonly string[]).includes(o.pattern) ? o.pattern : 'plain',
    variant: 'full',
    geometry: { cells: Array.from({ length: SURFACE_SAMPLES }, (_, i) => i) },
  };
}

/**
 * Single-point tools: paper patch, scissors, sticker, ribbon, pen text.
 * rot = orientation around the normal (e.g. from rotForDirection(camera up)). Returns null if not applicable.
 */
export function buildAtPoint(
  ctx: BuildCtx,
  tool: 'paper' | 'scissors' | 'sticker' | 'ribbon' | 'pen',
  opts: ToolOptions,
  hit: SurfaceHit,
  rot: number,
): OperationDraft | null {
  const base = { id: '', giftId: ctx.giftId, surfaceAnchor: qAnchor(hit), pattern: null } as const;
  let d: OperationDraft;
  switch (tool) {
    case 'paper':
      if (opts.paper.mode === 'full') return buildPaperFull(ctx, opts.paper);
      d = {
        ...base,
        tool,
        transform: { rot: qRot(rot), scale: qScale(clamp(opts.paper.size, TOOL_SIZE_RANGES.paper.min, TOOL_SIZE_RANGES.paper.max)) },
        color: colorIdx(opts.paper.color),
        pattern: (PATTERNS as readonly string[]).includes(opts.paper.pattern) ? opts.paper.pattern : 'plain',
        variant: 'patch',
        geometry: { cells: [] },
      };
      break;
    case 'scissors':
      d = {
        ...base,
        tool,
        transform: { rot: 0, scale: qScale(clamp(opts.scissors.size, TOOL_SIZE_RANGES.scissors.min, TOOL_SIZE_RANGES.scissors.max)) },
        color: null,
        variant: 'cut',
        geometry: { cells: [] },
      };
      break;
    case 'sticker':
      d = {
        ...base,
        tool,
        transform: { rot: qRot(rot), scale: qScale(clamp(opts.sticker.size, TOOL_SIZE_RANGES.sticker.min, TOOL_SIZE_RANGES.sticker.max)) },
        color: null,
        variant: (STICKERS as readonly string[]).includes(opts.sticker.id) ? opts.sticker.id : 'star',
        geometry: { cells: [] },
      };
      break;
    case 'ribbon':
      d = {
        ...base,
        tool,
        transform: { rot: qRot(rot), scale: RIBBON_SCALE },
        color: colorIdx(opts.ribbon.color),
        variant: (RIBBON_TYPES as readonly string[]).includes(opts.ribbon.type) ? opts.ribbon.type : 'band',
        geometry: { cells: [] },
      };
      break;
    case 'pen': {
      const text = sanitizePenText(opts.pen.text);
      if (opts.pen.mode !== 'text' || !text) return null;
      d = {
        ...base,
        tool,
        transform: { rot: qRot(rot), scale: PEN_TEXT_SCALE },
        color: colorIdx(opts.pen.color),
        variant: 'text',
        geometry: { cells: [], text, width: penWidthIdx(opts.pen.width) },
      };
      break;
    }
  }
  d.id = ctx.nextId();
  return finish(ctx.samples, d);
}

/** Tape strip from a drag (start → end). end null or too short = default length along rot. */
export function buildTape(
  ctx: BuildCtx,
  o: ToolOptions['tape'],
  start: SurfaceHit,
  end: SurfaceHit | null,
  fallbackRot: number,
): OperationDraft {
  let anchor = start;
  let rot = fallbackRot;
  let halfLen = TAPE_DEFAULT_HALF_LENGTH;
  if (end) {
    const delta = sub(end.p, start.p);
    const len = Math.hypot(...delta);
    if (len > 0.08) {
      const mid: Vec3 = [(start.p[0] + end.p[0]) / 2, (start.p[1] + end.p[1]) / 2, (start.p[2] + end.p[2]) / 2];
      const n = normalize([start.n[0] + end.n[0], start.n[1] + end.n[1], start.n[2] + end.n[2]]);
      anchor = { p: mid, n: Math.hypot(...n) > 0 ? n : start.n };
      rot = rotForDirection(anchor.n, delta);
      halfLen = clamp(len / 2, TAPE_MIN_HALF_LENGTH, TAPE_MAX_HALF_LENGTH);
    }
  }
  const type = (TAPE_TYPES as readonly string[]).includes(o.type) ? o.type : 'clear';
  const d: OperationDraft = {
    id: ctx.nextId(),
    giftId: ctx.giftId,
    tool: 'tape',
    surfaceAnchor: qAnchor(anchor),
    transform: { rot: qRot(rot), scale: qScale(halfLen) },
    color: type === 'clear' ? null : colorIdx(o.color),
    pattern: null,
    variant: type,
    geometry: { cells: [] },
  };
  return finish(ctx.samples, d);
}

/**
 * Pen stroke wire format: integers = round(coord * 1000) (|v| <= 2000), matching shared/engine validateDraft.
 * Decode with v / STROKE_SCALE.
 */
export const STROKE_SCALE = 1000;
const qi = (v: number) => Math.max(-2000, Math.min(2000, Math.round(v * STROKE_SCALE)));

/** Minimum spacing between recorded pen points (object units). */
export const PEN_POINT_SPACING = 0.025;
/** Pen points are lifted off the surface so tubes do not z-fight with wraps. */
export const PEN_LIFT = 0.02;

/** Pen freehand stroke. Points are object-local surface hits in drawing order. Null if empty. */
export function buildPenStroke(ctx: BuildCtx, o: ToolOptions['pen'], points: SurfaceHit[]): OperationDraft | null {
  const pts = simplifyStroke(points, PEN_POINT_SPACING, LIMITS.maxStrokePoints);
  if (pts.length === 0) return null;
  const stroke: number[] = [];
  for (const h of pts) {
    const n = normalize(h.n);
    stroke.push(qi(h.p[0] + n[0] * PEN_LIFT), qi(h.p[1] + n[1] * PEN_LIFT), qi(h.p[2] + n[2] * PEN_LIFT));
  }
  const d: OperationDraft = {
    id: ctx.nextId(),
    giftId: ctx.giftId,
    tool: 'pen',
    surfaceAnchor: qAnchor(pts[0]),
    transform: { rot: 0, scale: 0.1 },
    color: colorIdx(o.color),
    pattern: null,
    variant: 'draw',
    geometry: { cells: [], stroke, width: penWidthIdx(o.width) },
  };
  return finish(ctx.samples, d);
}

/** Drops points closer than `spacing` and downsamples evenly to at most `max` points. */
export function simplifyStroke(points: SurfaceHit[], spacing: number, max: number): SurfaceHit[] {
  const out: SurfaceHit[] = [];
  for (const p of points) {
    if (!p.p.every(Number.isFinite) || !p.n.every(Number.isFinite)) continue;
    const last = out[out.length - 1];
    if (!last || Math.hypot(...sub(p.p, last.p)) >= spacing) out.push(p);
  }
  if (out.length <= max) return out;
  const step = (out.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => out[Math.round(i * step)]);
}

export function penWidthIdx(w: number): number {
  return clamp(Math.round(Number.isFinite(w) ? w : 1), 0, PEN_WIDTHS.length - 1);
}

/** Trim, strip control characters and limit length (rendering also escapes: it is drawn on a canvas, never as HTML). */
export function sanitizePenText(t: string): string {
  return Array.from((t ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim())
    .slice(0, LIMITS.penTextMax)
    .join('');
}
