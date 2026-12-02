// Tool input → OperationDraft (shared/types.ts). Pure (no three/DOM) so it is unit-testable in node.
import { BOX_SHAPES, LIMITS, MATERIAL_COLORS, PATTERNS, PEN_WIDTHS, RIBBON_TYPES, STICKERS, TAPE_TYPES, type BoxShape } from '../../shared/constants';
import { boxFitFor, type BoxSpec } from '../../shared/boxes';
import type { ObjectType } from '../../shared/objects';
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
import { boxCells, boxSolid, boxVisualSize, clampBoxSize, hullFactor, hullSamples, type BoxFrame } from './boxGeom';
import { COORD_MAX } from '../../shared/engine/validate';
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
/** Max transform.scale on a box hull: sizes grow with the hull factor (authority limit is 10). */
export const HULL_SCALE_MAX = 10;
const qScale = (s: number, k = 1) => q3(clamp(Number.isFinite(s) ? s * k : 0.3 * k, SCALE_MIN, Math.min(HULL_SCALE_MAX, SCALE_MAX * k)));
const qRot = (r: number) => q3(Number.isFinite(r) ? ((r % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) : 0);

/**
 * User rotation: degrees → radians offset added to the camera-derived rot. Positive degrees turn the
 * decoration clockwise as seen on screen (same direction as CSS rotate()), since rot itself turns counter-clockwise
 * around the outward normal. Non-finite → 0; clamped to -360..360.
 */
export function rotOffset(deg: number | undefined): number {
  const d = Number.isFinite(deg) ? clamp(deg as number, -360, 360) : 0;
  return (-d * Math.PI) / 180 || 0;
}

/**
 * Rotation used for a ribbon: band = as set (0 = 세로, 90 = 가로). Bows (butterfly/flower/curling) keep their loops
 * left/right on screen: 세로/가로 (multiples of 90) leave them upright and other angles only tilt them by
 * -45..45 degrees.
 */
export function ribbonRotDeg(type: string, deg: number | undefined): number {
  const d = Number.isFinite(deg) ? (deg as number) : 0;
  if (type === 'band') return d;
  return d - 90 * Math.round(d / 90 - 1e-9) || 0;
}

/**
 * Footprint geometry for an operation (same shape the renderer draws). k = hull factor of the surface the op is
 * attached to (1 on the object; see hullFactor): fixed widths (tape, band ribbon, pen line) grow with it, while
 * sizes stored in transform.scale were already multiplied by k when the op was built.
 */
export function footprintForOp(op: Pick<Operation, 'tool' | 'variant' | 'surfaceAnchor' | 'transform' | 'geometry'>, k = 1): Footprint {
  const a = op.surfaceAnchor;
  if (op.tool === 'paper' && (op.variant === 'full' || op.variant === 'box')) return { kind: 'all' };
  if (op.tool === 'pen' && op.variant === 'draw') {
    const s = op.geometry.stroke ?? [];
    const points: Vec3[] = [];
    for (let i = 0; i + 2 < s.length; i += 3) points.push([s[i] / STROKE_SCALE, s[i + 1] / STROKE_SCALE, s[i + 2] / STROKE_SCALE]);
    const w = (PEN_WIDTHS[op.geometry.width ?? 1] ?? PEN_WIDTHS[1]) / 1000;
    return { kind: 'stroke', points, r: Math.max(PEN_CELL_RADIUS, w) * k };
  }
  if (!a) return { kind: 'circle', p: [0, 0, 0], n: [0, 0, 1], r: 0 };
  const { t } = tangentFrame(a.n, op.transform.rot);
  const scale = op.transform.scale;
  switch (op.tool) {
    case 'tape':
      return { kind: 'rect', p: a.p, n: a.n, d: t, halfLen: scale, halfWid: TAPE_HALF_WIDTH * k };
    case 'ribbon':
      if (op.variant === 'band') return { kind: 'band', p: a.p, planeN: normalize(cross(a.n, t)), halfWid: RIBBON_HALF_WIDTH * k };
      return { kind: 'circle', p: a.p, n: a.n, r: scale * 0.5 };
    case 'sticker':
      return { kind: 'circle', p: a.p, n: a.n, r: scale * 0.45 };
    case 'pen':
      return { kind: 'circle', p: a.p, n: a.n, r: scale * 0.45 };
    default: // paper patch, scissors
      return { kind: 'circle', p: a.p, n: a.n, r: scale };
  }
}

/** Frame used when none is given (tests): unit scale, floor at -1. */
export const DEFAULT_BOX_FRAME: BoxFrame = { scale: 1, floorY: -1 };

/**
 * Samples used for footprint cells: the object's own samples, or (when a live box wraps the object) the same
 * samples projected radially onto the outermost box hull — so cells stay indices into the object's samples.
 */
export function attachSamples(ctx: Pick<BuildCtx, 'samples' | 'hull' | 'frame'>): SurfaceSamples {
  return ctx.hull ? hullSamples(ctx.samples, boxSolid(ctx.hull.shape, ctx.hull.size, ctx.frame ?? DEFAULT_BOX_FRAME)) : ctx.samples;
}

/**
 * Size factor for ops built in this context: 1 on the object, larger on a big box hull so decorations look as big
 * relative to the box as they would on a bare object of that size.
 */
export function ctxHullFactor(ctx: Pick<BuildCtx, 'hull' | 'frame'>): number {
  return ctx.hull ? hullFactor(boxSolid(ctx.hull.shape, ctx.hull.size, ctx.frame ?? DEFAULT_BOX_FRAME)) : 1;
}

function finish(ctx: BuildCtx, draft: OperationDraft): OperationDraft {
  draft.geometry.cells = cellsForFootprint(attachSamples(ctx), footprintForOp(draft, ctxHullFactor(ctx)), MIN_VALID_CELLS);
  return draft;
}

export interface BuildCtx {
  giftId: string;
  /** The object's SURFACE_SAMPLES (object-local). */
  samples: SurfaceSamples;
  nextId: () => string;
  /** Outermost live box: ops are anchored on its surface. See hullOf(). */
  hull?: BoxSpec | null;
  /** Needed by buildBox to predict the fit. */
  objectType?: ObjectType;
  /** Object's box frame (world scale + floor), from src/scene getBoxFrame(); required with `hull`. */
  frame?: BoxFrame;
  /** Gift operations so far (incl. own pending ones), for the box fit prediction. */
  ops?: readonly Operation[];
}

/**
 * Hull that new ops attach to = the outermost (last live, by seq) box, at the size it is drawn at
 * (boxVisualSize: open/torn boxes are drawn at the size they needed). Null when there is no live box.
 */
export function hullOf(ops: readonly Operation[], objectType?: ObjectType): BoxSpec | null {
  const live = ops.filter((o) => !o.removed);
  const boxes = live.filter((o) => o.tool === 'paper' && o.variant === 'box' && o.geometry.box).sort((a, b) => a.seq - b.seq);
  const last = boxes[boxes.length - 1];
  if (!last) return null;
  const b = last.geometry.box!;
  return { shape: b.shape, size: objectType ? boxVisualSize(objectType, live, last) : clampBoxSize(b.size) };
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
  const k = ctxHullFactor(ctx);
  let d: OperationDraft;
  switch (tool) {
    case 'paper':
      if (opts.paper.mode === 'full') return buildPaperFull(ctx, opts.paper);
      if (opts.paper.mode === 'box') return buildBox(ctx, opts.paper);
      d = {
        ...base,
        tool,
        transform: { rot: qRot(rot + rotOffset(opts.paper.rotDeg)), scale: qScale(clamp(opts.paper.size, TOOL_SIZE_RANGES.paper.min, TOOL_SIZE_RANGES.paper.max), k) },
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
        transform: { rot: 0, scale: qScale(clamp(opts.scissors.size, TOOL_SIZE_RANGES.scissors.min, TOOL_SIZE_RANGES.scissors.max), k) },
        color: null,
        variant: 'cut',
        geometry: { cells: [] },
      };
      break;
    case 'sticker':
      d = {
        ...base,
        tool,
        transform: { rot: qRot(rot + rotOffset(opts.sticker.rotDeg)), scale: qScale(clamp(opts.sticker.size, TOOL_SIZE_RANGES.sticker.min, TOOL_SIZE_RANGES.sticker.max), k) },
        color: null,
        variant: (STICKERS as readonly string[]).includes(opts.sticker.id) ? opts.sticker.id : 'star',
        geometry: { cells: [] },
      };
      break;
    case 'ribbon':
      d = {
        ...base,
        tool,
        transform: { rot: qRot(rot + rotOffset(ribbonRotDeg(opts.ribbon.type, opts.ribbon.rotDeg))), scale: qScale(RIBBON_SCALE, k) },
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
        transform: { rot: qRot(rot + rotOffset(opts.pen.rotDeg)), scale: qScale(PEN_TEXT_SCALE, k) },
        color: colorIdx(opts.pen.color),
        variant: 'text',
        geometry: { cells: [], text, width: penWidthIdx(opts.pen.width) },
      };
      break;
    }
  }
  d.id = ctx.nextId();
  return finish(ctx, d);
}

/**
 * Paper 'box': a box of the chosen shape/size around the object (and any earlier boxes). Placed by a tap
 * anywhere. fit is a prediction from boxFitFor() over ctx.ops (the authority recomputes it); cells follow the fit:
 * snug/loose = all, open = all but the top of the object, torn = deterministic 50–70% (seeded by op id).
 */
export function buildBox(ctx: BuildCtx, o: ToolOptions['paper']): OperationDraft {
  const shape: BoxShape = (BOX_SHAPES as readonly string[]).includes(o.boxShape) ? o.boxShape : 'cube';
  const size = clampBoxSize(o.boxSize);
  const fit = ctx.objectType ? boxFitFor(ctx.objectType, shape, size, ctx.ops ?? []) : 'snug';
  const id = ctx.nextId();
  return {
    id,
    giftId: ctx.giftId,
    tool: 'paper',
    surfaceAnchor: null,
    transform: { rot: 0, scale: 1 },
    color: colorIdx(o.color),
    pattern: (PATTERNS as readonly string[]).includes(o.pattern) ? o.pattern : 'plain',
    variant: 'box',
    geometry: { cells: boxCells(fit, ctx.samples, id), box: { shape, size, fit } },
  };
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
  // Tap (no drag): camera direction + user rotation. Drag: the dragged direction as is (no offset).
  let rot = fallbackRot + rotOffset(o.rotDeg);
  const k = ctxHullFactor(ctx);
  let halfLen = TAPE_DEFAULT_HALF_LENGTH * k;
  if (end) {
    const delta = sub(end.p, start.p);
    const len = Math.hypot(...delta);
    if (len > 0.08) {
      const mid: Vec3 = [(start.p[0] + end.p[0]) / 2, (start.p[1] + end.p[1]) / 2, (start.p[2] + end.p[2]) / 2];
      const n = normalize([start.n[0] + end.n[0], start.n[1] + end.n[1], start.n[2] + end.n[2]]);
      anchor = { p: mid, n: Math.hypot(...n) > 0 ? n : start.n };
      rot = rotForDirection(anchor.n, delta);
      halfLen = clamp(len / 2, TAPE_MIN_HALF_LENGTH * k, TAPE_MAX_HALF_LENGTH * k);
    }
  }
  const type = (TAPE_TYPES as readonly string[]).includes(o.type) ? o.type : 'clear';
  const d: OperationDraft = {
    id: ctx.nextId(),
    giftId: ctx.giftId,
    tool: 'tape',
    surfaceAnchor: qAnchor(anchor),
    transform: { rot: qRot(rot), scale: qScale(halfLen / k, k) },
    color: type === 'clear' ? null : colorIdx(o.color),
    pattern: null,
    variant: type,
    geometry: { cells: [] },
  };
  return finish(ctx, d);
}

/**
 * Pen stroke wire format: integers = round(coord * 1000) (|v| <= COORD_MAX * 1000), matching shared/engine validateDraft.
 * Decode with v / STROKE_SCALE.
 */
export const STROKE_SCALE = 1000;
const STROKE_INT_LIMIT = Math.round(COORD_MAX * STROKE_SCALE);
const qi = (v: number) => Math.max(-STROKE_INT_LIMIT, Math.min(STROKE_INT_LIMIT, Math.round(v * STROKE_SCALE)));
/** transform.scale of a pen stroke on the object; on a hull it is multiplied by the hull factor (line width). */
export const PEN_STROKE_SCALE = 0.1;

/** Minimum spacing between recorded pen points (object units). */
export const PEN_POINT_SPACING = 0.025;
/** Pen points are lifted off the surface so tubes do not z-fight with wraps. */
export const PEN_LIFT = 0.02;

/** Pen freehand stroke. Points are object-local surface hits in drawing order. Null if empty. */
export function buildPenStroke(ctx: BuildCtx, o: ToolOptions['pen'], points: SurfaceHit[]): OperationDraft | null {
  const k = ctxHullFactor(ctx);
  const pts = simplifyStroke(points, PEN_POINT_SPACING * k, LIMITS.maxStrokePoints);
  if (pts.length === 0) return null;
  const stroke: number[] = [];
  const lift = PEN_LIFT * k;
  for (const h of pts) {
    const n = normalize(h.n);
    stroke.push(qi(h.p[0] + n[0] * lift), qi(h.p[1] + n[1] * lift), qi(h.p[2] + n[2] * lift));
  }
  const d: OperationDraft = {
    id: ctx.nextId(),
    giftId: ctx.giftId,
    tool: 'pen',
    surfaceAnchor: qAnchor(pts[0]),
    transform: { rot: 0, scale: qScale(PEN_STROKE_SCALE, k) },
    color: colorIdx(o.color),
    pattern: null,
    variant: 'draw',
    geometry: { cells: [], stroke, width: penWidthIdx(o.width) },
  };
  return finish(ctx, d);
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
