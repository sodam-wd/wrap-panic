// Pure layout math for share images (exact 1080×1080 / 1080×1920, SHARE_SIZES).
import { SHARE_SIZES, type ShareKind, type ShareRatio } from '@shared/constants';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ShareLayout {
  width: number;
  height: number;
  frame: Rect; // certificate panel
  header: Rect; // logo + title
  gifts: Rect; // area for gift render(s)
  info: Rect; // text rows / score table
  footer: Rect; // stamp + date line
  scale: number; // typography scale (1 = square)
}

export function shareSize(ratio: ShareRatio): { width: number; height: number } {
  return { ...SHARE_SIZES[ratio] };
}

export function computeShareLayout(kind: ShareKind, ratio: ShareRatio): ShareLayout {
  const { width, height } = SHARE_SIZES[ratio];
  const story = ratio === 'story';
  const margin = story ? 56 : 40;
  const frame = { x: margin, y: margin, w: width - margin * 2, h: height - margin * 2 };
  const pad = story ? 48 : 36;
  const inner = { x: frame.x + pad, y: frame.y + pad, w: frame.w - pad * 2, h: frame.h - pad * 2 };
  // story: logo (62%) + title block ends at ~H.y + 350 (serial line at scale 1.25), keep it inside the header
  const headerH = story ? 372 : 170;
  const footerH = story ? 170 : 110;
  const gap = story ? 32 : 20;
  const header = { x: inner.x, y: inner.y, w: inner.w, h: headerH };
  const footer = { x: inner.x, y: inner.y + inner.h - footerH, w: inner.w, h: footerH };
  const bodyY = header.y + headerH + gap;
  const bodyH = footer.y - gap - bodyY;
  // Fraction of the body used by gift renders vs. info rows.
  const giftFrac = kind === 'all' ? (story ? 0.8 : 0.82) : kind === 'personal' ? (story ? 0.66 : 0.66) : story ? 0.5 : 0.46;
  if (!story && kind !== 'all') {
    // square personal/team: renders left, info right
    const gw = Math.round(inner.w * (kind === 'personal' ? 0.56 : 0.5));
    return {
      width,
      height,
      frame,
      header,
      gifts: { x: inner.x, y: bodyY, w: gw, h: bodyH },
      info: { x: inner.x + gw + gap, y: bodyY, w: inner.w - gw - gap, h: bodyH },
      footer,
      scale: 1,
    };
  }
  const gh = Math.round(bodyH * giftFrac);
  return {
    width,
    height,
    frame,
    header,
    gifts: { x: inner.x, y: bodyY, w: inner.w, h: gh },
    info: { x: inner.x, y: bodyY + gh + gap, w: inner.w, h: bodyH - gh - gap },
    footer,
    scale: story ? 1.25 : 1,
  };
}

/** Square cells for n items inside `area`, maximizing cell size, centered. */
export function gridCells(n: number, area: Rect, gap = 12): Rect[] {
  if (n <= 0) return [];
  let best = { cols: 1, rows: n, size: 0 };
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    const size = Math.min((area.w - gap * (cols - 1)) / cols, (area.h - gap * (rows - 1)) / rows);
    if (size > best.size) best = { cols, rows, size };
  }
  const size = Math.floor(Math.max(0, best.size));
  const totalW = best.cols * size + gap * (best.cols - 1);
  const totalH = best.rows * size + gap * (best.rows - 1);
  const ox = area.x + (area.w - totalW) / 2;
  const oy = area.y + (area.h - totalH) / 2;
  const cells: Rect[] = [];
  for (let i = 0; i < n; i++) {
    const r = Math.floor(i / best.cols);
    const c = i % best.cols;
    // center a partially filled last row
    const inRow = r === best.rows - 1 ? n - r * best.cols : best.cols;
    const rowOffset = ((best.cols - inRow) * (size + gap)) / 2;
    cells.push({ x: Math.round(ox + rowOffset + c * (size + gap)), y: Math.round(oy + r * (size + gap)), w: size, h: size });
  }
  return cells;
}

/** Fit an image of (iw, ih) inside rect keeping aspect ratio (contain), centered. */
export function containRect(iw: number, ih: number, r: Rect): Rect {
  if (iw <= 0 || ih <= 0) return { ...r, w: 0, h: 0 };
  const s = Math.min(r.w / iw, r.h / ih);
  const w = iw * s;
  const h = ih * s;
  return { x: r.x + (r.w - w) / 2, y: r.y + (r.h - h) / 2, w, h };
}

export function shareFileName(kind: ShareKind, ratio: ShareRatio, stamp: string): string {
  const k = kind === 'personal' ? 'gift' : kind === 'all' ? 'all-gifts' : 'team-result';
  return `wrap-panic-${k}-${ratio === 'square' ? '1080x1080' : '1080x1920'}-${stamp}.png`;
}
