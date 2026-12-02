// Deterministic automatic scoring (자동 점수).
// Pure TypeScript: no three/DOM imports, so the same code runs in the Cloudflare Durable Object and
// in the browser-local engine. Input = stamped operations (cells are surface sample indices).
//
// Visibility model (shared with the renderer in src/scene):
//  - Operations are applied in seq order; removed (undone) operations are ignored completely.
//  - Every cell keeps a stack of material layers. Scissors clears the whole stack at its cells
//    (removes wrapping, never the object).
//  - Occluding materials: paper, ribbon, sticker, non-clear tape. Pen and clear tape do not occlude.
//  - An operation's visible cells = cells where it is still in the stack with no occluder above it.
//
// Exclusions: removed ops, fully/almost hidden ops (visible < MIN_VALID_CELLS), tiny ops
// (cells < MIN_VALID_CELLS), duplicates (same tool with Jaccard >= DUPLICATE_OVERLAP against an
// earlier counted op of that tool). Scissors are valid when they actually cut >= MIN_VALID_CELLS cells.
//
// Boxes: a covering material and a paper layer (look `box:color|pattern`).
// Coverage comes from its cells (closed = all, open = top uncovered, torn = partial). Material amount A counts
// box cells x BOX_MATERIAL_FACTOR[fit] so oversized (loose) boxes waste material (알뜰/미니멀). Tool = paper.
import type { BoxFit } from './constants';
import type { AutoCriterionId } from './objects';
import { DUPLICATE_OVERLAP, MIN_VALID_CELLS, SURFACE_SAMPLES } from './surface';
import type { Gift, Operation, Score } from './types';

/** "Effective layers" = max k such that at least this fraction of the surface has >= k distinct paper layers. */
export const LAYER_AREA_FRACTION = 0.25;
/** Fixed contribution per counted operation (so small decorations like stickers/pen still count). */
export const OP_BASE_CONTRIBUTION = 8;
/** Material amount multiplier per box fit: loose boxes use more cardboard than they cover. */
export const BOX_MATERIAL_FACTOR: Record<BoxFit, number> = { snug: 1, loose: 1.6, open: 1.2, torn: 1.3 };

export interface GiftMetrics {
  /** C: fraction of surface covered by surviving occluding material (after scissors). */
  coverage: number;
  /** Distinct visible material colors (counted ops). */
  colorCount: number;
  /** Distinct paper patterns among counted paper ops. */
  patternCount: number;
  /** Counted operations per tool. */
  toolCounts: Record<string, number>;
  /** N: counted material operations (all tools except scissors). */
  materialCount: number;
  /** Distinct tools among counted operations (incl. scissors). */
  toolKinds: number;
  /** A: occluding material area used (incl. hidden/cut material) / surface. */
  materialArea: number;
  /** P: fraction of surface where pen ink is visible. */
  penCoverage: number;
  /** Effective number of distinct paper layers. */
  layers: number;
  /** Visible contribution per author for this gift. */
  contributions: Record<string, number>;
}

function isOccluding(op: Operation): boolean {
  if (op.tool === 'paper' || op.tool === 'ribbon' || op.tool === 'sticker') return true;
  if (op.tool === 'tape') return op.variant !== 'clear';
  return false;
}

function isCovering(op: Operation): boolean {
  return isOccluding(op);
}

/** Sanitized unique in-range cells (authority validates too; scoring must never throw). */
function cleanCells(op: Operation): number[] {
  const raw = op.geometry?.cells;
  if (!Array.isArray(raw)) return [];
  const seen = new Uint8Array(SURFACE_SAMPLES);
  const out: number[] = [];
  for (const c of raw) {
    if (Number.isInteger(c) && c >= 0 && c < SURFACE_SAMPLES && !seen[c]) {
      seen[c] = 1;
      out.push(c);
    }
  }
  return out;
}

const WORDS = Math.ceil(SURFACE_SAMPLES / 32);

function toBits(cells: number[]): Uint32Array {
  const b = new Uint32Array(WORDS);
  for (const c of cells) b[c >>> 5] |= 1 << (c & 31);
  return b;
}

function popcount(x: number): number {
  x = x - ((x >>> 1) & 0x55555555);
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

/** Jaccard of two cell sets given as bitsets + sizes (allocation-free). */
function jaccardBits(a: Uint32Array, na: number, b: Uint32Array, nb: number): number {
  if (na === 0 && nb === 0) return 1;
  let inter = 0;
  for (let w = 0; w < WORDS; w++) inter += popcount(a[w] & b[w]);
  const union = na + nb - inter;
  return union === 0 ? 0 : inter / union;
}

function sortedLiveOps(gift: Gift): Operation[] {
  return gift.operations
    .filter((o) => !o.removed)
    .slice()
    .sort((x, y) => x.seq - y.seq || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
}

/** Full per-gift analysis. Deterministic for identical input. */
export function analyzeGift(gift: Gift): GiftMetrics {
  const ops = sortedLiveOps(gift);
  const cells = ops.map(cleanCells);
  const stacks: number[][] = Array.from({ length: SURFACE_SAMPLES }, () => []);
  const cutCells = new Array<number>(ops.length).fill(0);

  ops.forEach((op, i) => {
    if (op.tool === 'scissors') {
      for (const c of cells[i]) {
        if (stacks[c].length > 0) {
          cutCells[i]++;
          stacks[c] = [];
        }
      }
    } else {
      for (const c of cells[i]) stacks[c].push(i);
    }
  });

  const visible = new Array<number>(ops.length).fill(0);
  let coveredCells = 0;
  let penCells = 0;
  const layerDepth = new Array<number>(SURFACE_SAMPLES).fill(0);
  for (let c = 0; c < SURFACE_SAMPLES; c++) {
    const st = stacks[c];
    let penHere = false;
    for (let k = st.length - 1; k >= 0; k--) {
      const op = ops[st[k]];
      visible[st[k]]++;
      if (op.tool === 'pen') penHere = true;
      if (isOccluding(op)) break;
    }
    if (penHere) penCells++;
    if (st.some((i) => isCovering(ops[i]))) coveredCells++;
    const looks = new Set<string>();
    for (const i of st) {
      const op = ops[i];
      if (op.tool === 'paper') looks.add(`${op.variant === 'box' ? 'box:' : ''}${op.color ?? -1}|${op.pattern ?? ''}`);
    }
    layerDepth[c] = looks.size;
  }

  // Validity + duplicate filtering (in seq order).
  const counted: number[] = [];
  const keptByTool: Record<string, number[]> = {};
  const bits: (Uint32Array | undefined)[] = new Array(ops.length);
  ops.forEach((op, i) => {
    if (cells[i].length < MIN_VALID_CELLS) return;
    const ok = op.tool === 'scissors' ? cutCells[i] >= MIN_VALID_CELLS : visible[i] >= MIN_VALID_CELLS;
    if (!ok) return;
    const kept = (keptByTool[op.tool] ??= []);
    const ni = cells[i].length;
    const bi = (bits[i] ??= toBits(cells[i]));
    const dup = kept.some((j) => {
      const nj = cells[j].length;
      // Jaccard <= min/max, so size-mismatched pairs can never be duplicates.
      if (Math.min(ni, nj) < DUPLICATE_OVERLAP * Math.max(ni, nj)) return false;
      return jaccardBits(bits[j]!, nj, bi, ni) >= DUPLICATE_OVERLAP;
    });
    if (dup) return;
    kept.push(i);
    counted.push(i);
  });

  const colors = new Set<number>();
  const patterns = new Set<string>();
  const toolCounts: Record<string, number> = {};
  const contributions: Record<string, number> = {};
  let materialCount = 0;
  for (const i of counted) {
    const op = ops[i];
    toolCounts[op.tool] = (toolCounts[op.tool] ?? 0) + 1;
    if (op.tool !== 'scissors') {
      materialCount++;
      const clear = op.tool === 'tape' && op.variant === 'clear';
      if (!clear && op.color !== null && Number.isInteger(op.color)) colors.add(op.color);
    }
    if (op.tool === 'paper' && op.pattern) patterns.add(op.pattern);
    const amount = (op.tool === 'scissors' ? cutCells[i] : visible[i]) + OP_BASE_CONTRIBUTION;
    contributions[op.author] = (contributions[op.author] ?? 0) + amount;
  }

  let area = 0;
  ops.forEach((op, i) => {
    if (!isCovering(op) || cells[i].length < MIN_VALID_CELLS) return;
    const fit = op.tool === 'paper' && op.variant === 'box' ? op.geometry?.box?.fit : undefined;
    area += cells[i].length * (fit && fit in BOX_MATERIAL_FACTOR ? BOX_MATERIAL_FACTOR[fit] : 1);
  });

  const minLayerCells = Math.ceil(SURFACE_SAMPLES * LAYER_AREA_FRACTION);
  let layers = 0;
  for (let k = 1; k <= 64; k++) {
    let n = 0;
    for (let c = 0; c < SURFACE_SAMPLES; c++) if (layerDepth[c] >= k) n++;
    if (n >= minLayerCells) layers = k;
    else break;
  }

  return {
    coverage: coveredCells / SURFACE_SAMPLES,
    colorCount: colors.size,
    patternCount: patterns.size,
    toolCounts,
    materialCount,
    toolKinds: Object.keys(toolCounts).length,
    materialArea: area / SURFACE_SAMPLES,
    penCoverage: penCells / SURFACE_SAMPLES,
    layers,
    contributions,
  };
}

/** 1 - normalized Gini over the team's players (players with no work count as 0). 0..1. */
export function evenness(values: number[]): number {
  const n = values.length;
  const total = values.reduce((a, b) => a + b, 0);
  if (total <= 0) return 0;
  if (n <= 1) return 1;
  let diff = 0;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) diff += Math.abs(values[i] - values[j]);
  const gini = diff / (2 * n * total);
  const maxGini = (n - 1) / n;
  return Math.max(0, Math.min(1, 1 - gini / maxGini));
}

/** Raw (unrounded, unclamped) criterion value for one gift. */
export function giftCriterionValue(
  m: GiftMetrics,
  criterion: AutoCriterionId,
  teamPlayerIds: string[],
): number {
  const C = m.coverage;
  const N = m.materialCount;
  switch (criterion) {
    case 'tight':
      return 100 * C;
    case 'rainbow':
      return Math.min(100, (100 * m.colorCount) / 6);
    case 'pattern':
      return Math.min(100, 20 * m.patternCount);
    case 'ribbonRich':
      return Math.min(100, 20 * (m.toolCounts.ribbon ?? 0));
    case 'tapeMaster':
      return Math.min(100, 12.5 * (m.toolCounts.tape ?? 0));
    case 'stickerParty':
      return Math.min(100, 10 * (m.toolCounts.sticker ?? 0));
    case 'minimal':
      return (100 * C) / Math.max(1, N / 3);
    case 'allround':
      return (100 * m.toolKinds) / 6;
    case 'thrifty':
      return 100 * C * Math.min(1, C / Math.max(m.materialArea, 0.001));
    case 'together': {
      const ids = teamPlayerIds.length > 0 ? teamPlayerIds : Object.keys(m.contributions).sort();
      return 100 * evenness(ids.map((id) => m.contributions[id] ?? 0));
    }
    case 'doodle': {
      const P = m.penCoverage;
      if (P <= 0) return 0;
      return 100 * Math.min(P / 0.1, 1, 0.3 / Math.max(P, 0.001));
    }
    case 'layers':
      return Math.min(100, 25 * m.layers);
    default:
      return 0;
  }
}

function clampScore(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(100, Math.round(v)));
}

/**
 * Team automatic scores: per-gift value, then team average, integer round, clamp 0..100.
 * team = gifts[0]?.team ?? 0. One Score per criterion, in the given order.
 */
export function computeTeamAutoScores(
  gifts: Gift[],
  criteria: AutoCriterionId[],
  teamPlayerIds: string[],
): Score[] {
  const team = gifts[0]?.team ?? 0;
  const metrics = gifts.map(analyzeGift);
  return criteria.map((criterion) => {
    if (metrics.length === 0) return { team, criterion, value: 0 };
    let sum = 0;
    for (const m of metrics) sum += Math.max(0, Math.min(100, giftCriterionValue(m, criterion, teamPlayerIds)));
    return { team, criterion, value: clampScore(sum / metrics.length) };
  });
}

/** Visible contribution per author summed over gifts (undone/hidden/duplicate work excluded). */
export function computeContributions(gifts: Gift[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const g of gifts) {
    const c = analyzeGift(g).contributions;
    for (const id of Object.keys(c).sort()) out[id] = (out[id] ?? 0) + c[id];
  }
  return out;
}
