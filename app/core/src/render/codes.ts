/// <reference path="./bwip-js.d.ts" />
/**
 * QR codes and barcodes, drawn as whole-dot rectangles so every module is an exact integer number of dots.
 * QR: qrcode-generator. Barcodes: bwip-js (module pattern only, via `bwipjs.raw`), loaded on first use (~2 MB).
 * Bad data (too long, wrong EAN check digit, letters in EAN) draws nothing; layout reports problems, painters don't.
 */
import qrcode from 'qrcode-generator';
import { anchorBox, type Box } from '../layout/layout.ts';
import type { BarcodeElement, QrElement } from '../schema/elements.ts';
import type { DrawEnv, Painter } from './env.ts';

type Ctx = DrawEnv['ctx'];
type Raw1D = { sbs: number[] };
type Raw2D = { pixs: number[]; pixx: number; pixy: number };

let bwip: Promise<typeof import('bwip-js').default> | undefined;
const loadBwip = () => (bwip ??= import('bwip-js').then((m) => m.default));

/** UTF-8 bytes as a binary string (qrcode-generator's byte mode takes one char per byte). */
const utf8 = (s: string): string => String.fromCharCode(...new TextEncoder().encode(s));

/** Clip to the element box so oversized codes never spill onto neighbours. */
function clipTo(ctx: Ctx, b: Box): void {
  ctx.beginPath();
  ctx.rect(b.x, b.y, b.w, b.h);
  ctx.clip();
}

/**
 * Draw a module matrix (square modules of `m` dots) anchored in the box, with a quiet zone of `qz` modules.
 * `module` given: exact size; otherwise the largest integer module that fits (at least 1, clipped).
 */
function drawMatrix(env: DrawEnv, box: Box, cols: number, rows: number, dark: (r: number, c: number) => boolean,
  o: { module?: number; qz: number; invert?: boolean; anchor?: BarcodeElement['anchor'] }): void {
  const tw = cols + 2 * o.qz;
  const th = rows + 2 * o.qz;
  const m = o.module ?? Math.max(1, Math.floor(Math.min(box.w / tw, box.h / th)));
  const a = anchorBox(box, tw * m, th * m, o.anchor ?? 'center');
  const x0 = Math.round(a.x);
  const y0 = Math.round(a.y);
  const { ctx } = env;
  clipTo(ctx, box);
  if (o.invert) {
    ctx.fillStyle = env.ink;
    ctx.fillRect(x0, y0, tw * m, th * m);
    ctx.fillStyle = env.paper;
  }
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (!dark(r, c)) continue;
      let run = 1;
      while (c + run < cols && dark(r, c + run)) run++;
      ctx.fillRect(x0 + (o.qz + c) * m, y0 + (o.qz + r) * m, run * m, m);
      c += run - 1;
    }
  }
}

export const paintQr: Painter = (env, el) => {
  const e = el.element as QrElement;
  const data = el.content ?? e.data;
  if (!data) return;
  const qr = qrcode(0, e.ecc ?? 'M');
  try {
    qr.addData(utf8(data), 'Byte');
    qr.make();
  } catch {
    env.warn?.(`QR data is too long (${data.length} characters) for any QR size at error correction ${e.ecc ?? 'M'}`);
    return;
  }
  const n = qr.getModuleCount();
  drawMatrix(env, el.box, n, n, (r, c) => qr.isDark(r, c), { module: e.module, qz: e.quietZone ?? 1, invert: e.invert, anchor: e.anchor });
};

/** EAN-13 / UPC-A check digit appended when the data leaves it off (the printed text shows all digits). */
function withCheckDigit(data: string, len: number): string {
  if (data.length !== len - 1 || !/^\d+$/.test(data)) return data;
  let sum = 0;
  for (let i = 0; i < data.length; i++) sum += Number(data[data.length - 1 - i]) * (i % 2 === 0 ? 3 : 1);
  return data + ((10 - (sum % 10)) % 10);
}

/** A run of human-readable text: centred/aligned at module `at`, at most `room` modules wide. */
type TextPart = { s: string; at: number; align: CanvasTextAlign; room: number };

/** EAN/UPC: module ranges of the long guard bars, and where the digit groups go (module positions). */
const RETAIL: Record<string, { len: number; guards: [number, number][]; text: (d: string) => TextPart[] }> = {
  ean13: {
    len: 13,
    guards: [[0, 3], [45, 50], [92, 95]],
    text: (d) => [
      { s: d[0]!, at: -2, align: 'right', room: 8 }, { s: d.slice(1, 7), at: 24, align: 'center', room: 39 },
      { s: d.slice(7), at: 71, align: 'center', room: 39 },
    ],
  },
  upca: {
    len: 12,
    guards: [[0, 10], [45, 50], [85, 95]],
    text: (d) => [
      { s: d[0]!, at: -2, align: 'right', room: 8 }, { s: d.slice(1, 6), at: 27.5, align: 'center', room: 32 },
      { s: d.slice(6, 11), at: 67.5, align: 'center', room: 32 }, { s: d[11]!, at: 97, align: 'left', room: 8 },
    ],
  },
};

export const paintBarcode: Painter = async (env, el) => {
  const e = el.element as BarcodeElement;
  const retail = RETAIL[e.format];
  const data = retail ? withCheckDigit(el.content ?? e.data, retail.len) : el.content ?? e.data;
  if (!data) return;
  let sym: Raw1D | Raw2D | undefined;
  try {
    sym = (await loadBwip()).raw(e.format, data, {})[0];
  } catch (err) {
    env.warn?.(`"${data}" can't be encoded as ${e.format}: ${(err as Error).message}`);
    return;
  }
  if (!sym) return;
  const { ctx } = env;
  const box = el.box;
  if ('pixs' in sym) {
    const { pixs, pixx, pixy } = sym;
    drawMatrix(env, box, pixx, pixy, (r, c) => pixs[r * pixx + c] === 1, { module: e.module, qz: e.quietZone ?? 1, anchor: e.anchor });
    return;
  }

  const widths = sym.sbs.map((v) => Math.max(1, Math.round(v)));
  if (widths.length % 2 === 0) widths.pop(); // trailing inter-character gap (code39)
  const total = widths.reduce((a, v) => a + v, 0);
  const qz = e.quietZone ?? 10;
  const m = e.module ?? Math.max(1, Math.floor(box.w / (total + 2 * qz)));
  const a = anchorBox(box, (total + 2 * qz) * m, box.h, e.anchor ?? 'center');
  const x0 = Math.round(a.x) + qz * m;
  const y0 = Math.round(box.y);
  const h = Math.round(box.h);

  const parts: TextPart[] = retail?.text(data) ?? [{ s: data, at: total / 2, align: 'center', room: total + 2 * qz }];
  let textSize = 0;
  if (e.showText ?? true) {
    const font = (size: number) => `${size}px "${env.fontFamily(e.textFont ?? env.defaults?.font, 500)}"`;
    textSize = Math.round(e.textSize ?? Math.max(12, Math.round(h * 0.18)));
    ctx.font = font(textSize);
    // Shrink the text until every part fits its room under (or beside) the bars.
    const k = Math.min(1, ...parts.map((p) => (p.room * m) / Math.max(1, ctx.measureText(p.s).width)));
    if (k < 1) ctx.font = font((textSize = Math.max(6, Math.floor(textSize * k))));
  }
  const gap = textSize ? Math.max(1, Math.round(textSize * 0.15)) : 0;
  const barH = Math.max(1, h - textSize - gap);
  const guardH = retail && textSize ? Math.min(h, barH + Math.round(textSize / 2)) : barH;

  clipTo(ctx, box);
  ctx.fillStyle = env.ink;
  for (let i = 0, pos = 0; i < widths.length; pos += widths[i]!, i++) {
    if (i % 2) continue; // odd entries are spaces
    const long = retail?.guards.some(([s, t]) => pos >= s && pos < t);
    ctx.fillRect(x0 + pos * m, y0, widths[i]! * m, long ? guardH : barH);
  }
  if (!textSize) return;
  ctx.textBaseline = 'bottom';
  for (const p of parts) {
    ctx.textAlign = p.align;
    ctx.fillText(p.s, x0 + p.at * m, y0 + h);
  }
};
