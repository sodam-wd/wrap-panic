// Share image compositor: "delivery certificate" style. Real 3D renders (injected renderer) + 2D Canvas
// graphics, using only approved PNGs (logo, gift, sparkle, trophy, crown, medal-*) and the approved fonts.
import { SHARE_SIZES, TEAMS, UI_COLORS, type ShareKind, type ShareRatio } from '@shared/constants';
import type { Gift } from '@shared/types';
import { assetUrl } from '../assets';
import { computeShareLayout, containRect, gridCells, type Rect } from './layout';

/** Renders a gift to an image of about w×h (transparent background preferred). */
export type GiftRenderer = (gift: Gift, w: number, h: number) => Promise<CanvasImageSource & { width: number; height: number }>;

export interface ShareGift {
  gift: Gift;
  team: number;
  title: string; // object name
  contributors: string[]; // nicknames
}

export interface ShareTeam {
  team: number;
  label: string; // e.g. '핑크 팀 A'
  total: number;
  maxTotal: number;
  rows: { name: string; value: number }[];
  winner: boolean;
}

export interface ShareInput {
  kind: ShareKind;
  ratio: ShareRatio;
  modeLabel: string; // '싱글' / '협동' / '대결 · 동시' ...
  serial: string; // certificate number text
  dateText: string;
  gifts: ShareGift[];
  teams: ShareTeam[]; // for 'team' (first = the team being certified) and joint-winner info
}

const FONT_KO = '"Gmarket Sans", "GmarketSansBold", Pretendard, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
const FONT_EN = '"Lilita One", "Gmarket Sans", Pretendard, sans-serif';
const FONT_BODY = 'Pretendard, "Apple SD Gothic Neo", "Malgun Gothic", system-ui, sans-serif';
const FONT_NUM = '"Barlow Condensed", Pretendard, sans-serif';

const imgCache = new Map<string, Promise<HTMLImageElement>>();
function loadImage(name: string): Promise<HTMLImageElement> {
  let p = imgCache.get(name);
  if (!p) {
    p = new Promise((resolve, reject) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('image ' + name));
      img.src = assetUrl(name);
    });
    imgCache.set(name, p);
  }
  return p;
}

async function ensureFonts() {
  try {
    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
    if (!fonts) return;
    await Promise.race([
      Promise.all([
        fonts.load(`700 40px "Gmarket Sans"`, '배송 증명서'),
        fonts.load(`40px "Lilita One"`, 'WRAP'),
        fonts.load(`700 40px "Barlow Condensed"`, '0123'),
        fonts.load(`400 40px Pretendard`, '가나다'),
      ]),
      new Promise((r) => setTimeout(r, 2500)),
    ]);
  } catch {
    /* system fallback fonts */
  }
}

function roundRect(ctx: CanvasRenderingContext2D, r: Rect, radius: number) {
  ctx.beginPath();
  ctx.moveTo(r.x + radius, r.y);
  ctx.arcTo(r.x + r.w, r.y, r.x + r.w, r.y + r.h, radius);
  ctx.arcTo(r.x + r.w, r.y + r.h, r.x, r.y + r.h, radius);
  ctx.arcTo(r.x, r.y + r.h, r.x, r.y, radius);
  ctx.arcTo(r.x, r.y, r.x + r.w, r.y, radius);
  ctx.closePath();
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1);
  return t + '…';
}

function drawImageContain(ctx: CanvasRenderingContext2D, img: CanvasImageSource & { width: number; height: number }, r: Rect) {
  const c = containRect(img.width, img.height, r);
  if (c.w > 0) ctx.drawImage(img, c.x, c.y, c.w, c.h);
}

function teamTag(ctx: CanvasRenderingContext2D, team: number, x: number, y: number, size: number) {
  const t = TEAMS[team] ?? TEAMS[0];
  ctx.save();
  ctx.fillStyle = t.color;
  roundRect(ctx, { x, y, w: size, h: size }, 6);
  ctx.fill();
  ctx.fillStyle = UI_COLORS.charcoal;
  ctx.font = `${Math.round(size * 0.62)}px ${FONT_EN}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(t.short, x + size / 2, y + size / 2 + 1);
  ctx.restore();
}

export async function composeShareImage(input: ShareInput, render: GiftRenderer): Promise<HTMLCanvasElement> {
  const { width, height } = SHARE_SIZES[input.ratio];
  const L = computeShareLayout(input.kind, input.ratio);
  const s = L.scale;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2d context unavailable');
  await ensureFonts();
  const [logo, giftImg, sparkle, trophy, crown, medalGold, medalSilver] = await Promise.all(
    ['logo', 'gift', 'sparkle', 'trophy', 'crown', 'medal-gold', 'medal-silver'].map((n) => loadImage(n).catch(() => null)),
  );

  // Background: cream with soft beige tiles (factory floor feel), no heavy outlines.
  ctx.fillStyle = UI_COLORS.cream;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = UI_COLORS.beige;
  const tile = 60;
  for (let y = 0; y < height; y += tile) for (let x = (y / tile) % 2 ? tile : 0; x < width; x += tile * 2) ctx.fillRect(x, y, tile, tile);

  // Certificate panel
  ctx.save();
  ctx.shadowColor = 'rgba(81,77,72,0.18)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = '#FFFDF8';
  roundRect(ctx, L.frame, 8);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(81,77,72,0.35)';
  ctx.lineWidth = 2;
  roundRect(ctx, L.frame, 8);
  ctx.stroke();
  ctx.setLineDash([10, 8]);
  ctx.strokeStyle = UI_COLORS.lavender;
  roundRect(ctx, { x: L.frame.x + 14, y: L.frame.y + 14, w: L.frame.w - 28, h: L.frame.h - 28 }, 6);
  ctx.stroke();
  ctx.setLineDash([]);

  // Header: logo (as-is) + title
  const H = L.header;
  const STORY_LOGO_H = 186; // fixed so the title block below never grows into the gift area
  const logoBox = input.ratio === 'story' ? { x: H.x + H.w * 0.15, y: H.y, w: H.w * 0.7, h: STORY_LOGO_H } : { x: H.x, y: H.y, w: H.w * 0.42, h: H.h };
  if (logo) drawImageContain(ctx, logo, logoBox);
  ctx.fillStyle = UI_COLORS.charcoal;
  const titleX = input.ratio === 'story' ? H.x + H.w / 2 : H.x + H.w;
  ctx.textAlign = input.ratio === 'story' ? 'center' : 'right';
  const tY = input.ratio === 'story' ? H.y + STORY_LOGO_H + 10 : H.y + 24;
  ctx.textBaseline = 'top';
  ctx.font = `${Math.round(30 * s)}px ${FONT_EN}`;
  ctx.fillStyle = UI_COLORS.peach;
  ctx.fillText('DELIVERY CERTIFICATE', titleX, tY);
  ctx.fillStyle = UI_COLORS.charcoal;
  ctx.font = `700 ${Math.round(46 * s)}px ${FONT_KO}`;
  const kindTitle = input.kind === 'personal' ? '선물 배송 증명서' : input.kind === 'all' ? '전체 선물 배송 증명서' : '팀 결과 증명서';
  ctx.fillText(kindTitle, titleX, tY + 40 * s);
  ctx.font = `500 ${Math.round(22 * s)}px ${FONT_BODY}`;
  ctx.fillStyle = 'rgba(81,77,72,0.75)';
  ctx.fillText(`${input.modeLabel} · No. ${input.serial}`, titleX, tY + 100 * s);

  // Gifts
  const gifts = input.kind === 'personal' ? input.gifts.slice(0, 1) : input.gifts;
  const cells = gridCells(gifts.length, L.gifts, input.kind === 'all' ? 12 : 20);
  for (let i = 0; i < gifts.length; i++) {
    const cell = cells[i];
    ctx.fillStyle = i % 2 ? '#F7F1FB' : '#F3F8F5';
    roundRect(ctx, cell, 6);
    ctx.fill();
    try {
      const px = Math.max(96, Math.min(1024, Math.round(cell.w)));
      const img = await render(gifts[i].gift, px, px);
      drawImageContain(ctx, img, { x: cell.x + 4, y: cell.y + 4, w: cell.w - 8, h: cell.h - 8 });
    } catch {
      if (giftImg) drawImageContain(ctx, giftImg, { x: cell.x + cell.w * 0.25, y: cell.y + cell.h * 0.25, w: cell.w * 0.5, h: cell.h * 0.5 });
    }
    if (input.kind === 'all' || input.teams.length > 1) teamTag(ctx, gifts[i].team, cell.x + 8, cell.y + 8, Math.max(22, Math.min(40, cell.w * 0.16)));
    if (input.kind === 'all' && cell.w >= 110) {
      ctx.fillStyle = UI_COLORS.charcoal;
      ctx.font = `600 ${Math.round(Math.min(20, cell.w * 0.1))}px ${FONT_BODY}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(fitText(ctx, gifts[i].title, cell.w - 12), cell.x + cell.w / 2, cell.y + cell.h - 6);
    }
  }

  // Info
  const I = L.info;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  if (input.kind === 'personal' && gifts[0]) {
    const g = gifts[0];
    const rows: [string, string][] = [
      ['품목', g.title],
      ['출고 팀', (TEAMS[g.team] ?? TEAMS[0]).labelKo + ' ' + (TEAMS[g.team] ?? TEAMS[0]).short],
      ['포장 담당', g.contributors.length ? g.contributors.join(', ') : '-'],
      ['배송 상태', '출고 완료'],
    ];
    drawRows(ctx, rows, I, s);
  } else if (input.kind === 'all') {
    const byTeam = new Map<number, number>();
    for (const g of gifts) byTeam.set(g.team, (byTeam.get(g.team) ?? 0) + 1);
    const rows: [string, string][] = [...byTeam].map(([t, n]) => [`${(TEAMS[t] ?? TEAMS[0]).labelKo} ${(TEAMS[t] ?? TEAMS[0]).short}`, `${n}개 출고`]);
    rows.push(['총 출고', `${gifts.length}개`]);
    drawRows(ctx, rows, I, s, input.ratio === 'square' ? 2 : 1);
  } else if (input.kind === 'team' && input.teams[0]) {
    const t = input.teams[0];
    const rowH = Math.min(52 * s, I.h / (t.rows.length + 2));
    ctx.font = `700 ${Math.round(30 * s)}px ${FONT_KO}`;
    ctx.fillStyle = UI_COLORS.charcoal;
    teamTag(ctx, t.team, I.x, I.y, Math.round(36 * s));
    ctx.fillText(fitText(ctx, t.label, I.w - 60 * s), I.x + 48 * s, I.y + 2);
    let y = I.y + rowH * 1.2;
    for (const r of t.rows) {
      ctx.font = `500 ${Math.round(24 * s)}px ${FONT_BODY}`;
      ctx.fillStyle = 'rgba(81,77,72,0.85)';
      ctx.textAlign = 'left';
      ctx.fillText(fitText(ctx, r.name, I.w * 0.7), I.x, y + 6);
      ctx.font = `700 ${Math.round(32 * s)}px ${FONT_NUM}`;
      ctx.fillStyle = UI_COLORS.charcoal;
      ctx.textAlign = 'right';
      ctx.fillText(String(r.value), I.x + I.w, y);
      ctx.fillStyle = UI_COLORS.beige;
      ctx.fillRect(I.x, y + rowH - 6, I.w, 2);
      y += rowH;
    }
    ctx.textAlign = 'left';
    ctx.font = `700 ${Math.round(28 * s)}px ${FONT_KO}`;
    ctx.fillStyle = UI_COLORS.charcoal;
    ctx.fillText('합계', I.x, y + 10);
    ctx.textAlign = 'right';
    ctx.font = `700 ${Math.round(56 * s)}px ${FONT_NUM}`;
    ctx.fillText(`${t.total}`, I.x + I.w - 90 * s, y - 2);
    ctx.font = `700 ${Math.round(28 * s)}px ${FONT_NUM}`;
    ctx.fillStyle = 'rgba(81,77,72,0.6)';
    ctx.fillText(`/ ${t.maxTotal}`, I.x + I.w, y + 18 * s);
    const badge = t.winner ? trophy : input.teams.length > 1 ? medalSilver : medalGold;
    const bs = Math.min(150 * s, I.h * 0.3);
    if (badge && y + 70 * s + bs < I.y + I.h + 40) drawImageContain(ctx, badge, { x: I.x + I.w - bs, y: y + 70 * s, w: bs, h: bs });
    if (t.winner && crown) {
      const cs = 64 * s;
      drawImageContain(ctx, crown, { x: I.x + I.w - bs - cs - 12, y: y + 70 * s + bs - cs, w: cs, h: cs });
      ctx.textAlign = 'left';
      ctx.font = `700 ${Math.round(34 * s)}px ${FONT_KO}`;
      ctx.fillStyle = UI_COLORS.success;
      ctx.fillText(input.teams.filter((x) => x.winner).length > 1 ? '공동 우승!' : '우승!', I.x, y + 80 * s);
    }
  }

  // Footer: date line + round stamp
  const F = L.footer;
  ctx.strokeStyle = UI_COLORS.beige;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(F.x, F.y + 4);
  ctx.lineTo(F.x + F.w, F.y + 4);
  ctx.stroke();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(81,77,72,0.75)';
  ctx.font = `500 ${Math.round(22 * s)}px ${FONT_BODY}`;
  ctx.fillText(`발행 ${input.dateText}`, F.x, F.y + F.h * 0.4);
  ctx.font = `${Math.round(24 * s)}px ${FONT_EN}`;
  ctx.fillStyle = UI_COLORS.charcoal;
  ctx.fillText('WRAP PANIC! TOY FACTORY', F.x, F.y + F.h * 0.72);
  const r = Math.min(F.h * 0.46, 70 * s);
  const cx = F.x + F.w - r - 6;
  const cy = F.y + F.h / 2 + 4;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.18);
  ctx.globalAlpha = 0.85;
  ctx.strokeStyle = UI_COLORS.danger;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, r - 8, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = UI_COLORS.danger;
  ctx.textAlign = 'center';
  ctx.font = `700 ${Math.round(r * 0.36)}px ${FONT_KO}`;
  ctx.fillText('배송 완료', 0, -r * 0.12);
  ctx.font = `${Math.round(r * 0.26)}px ${FONT_EN}`;
  ctx.fillText('SHIPPED', 0, r * 0.3);
  ctx.restore();
  if (sparkle) drawImageContain(ctx, sparkle, { x: cx - r * 2.3, y: cy - r * 0.8, w: r * 0.9, h: r * 0.9 });
  if (giftImg && input.kind !== 'all') drawImageContain(ctx, giftImg, { x: L.frame.x + L.frame.w - 120 * s, y: L.frame.y - 30, w: 110 * s, h: 110 * s });

  return canvas;
}

function drawRows(ctx: CanvasRenderingContext2D, rows: [string, string][], I: Rect, s: number, cols = 1) {
  const perCol = Math.ceil(rows.length / cols);
  const colW = (I.w - (cols - 1) * 24) / cols;
  const rowH = Math.min(84 * s, I.h / Math.max(1, perCol));
  rows.forEach(([k, v], i) => {
    const c = Math.floor(i / perCol);
    const x = I.x + c * (colW + 24);
    const y = I.y + (i % perCol) * rowH;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = `500 ${Math.round(20 * s)}px ${FONT_BODY}`;
    ctx.fillStyle = 'rgba(81,77,72,0.65)';
    ctx.fillText(k, x, y);
    ctx.font = `700 ${Math.round(28 * s)}px ${FONT_KO}`;
    ctx.fillStyle = UI_COLORS.charcoal;
    ctx.fillText(fitText(ctx, v, colW), x, y + 26 * s);
  });
}
