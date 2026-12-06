import { mkdirSync, writeFileSync } from 'node:fs';
import bwipjs from 'bwip-js';
import qrcode from 'qrcode-generator';
import { describe, expect, it } from 'vitest';
import { getDot, type Bitmap1 } from '../../src/bitmap.ts';
import { nodeCanvasFactory, nodeFontResolver } from '../../src/node/index.ts';
import { render } from '../../src/render/render.ts';
import type { Element } from '../../src/schema/elements.ts';
import type { Template } from '../../src/schema/template.ts';

// Fonts may not be bundled yet (another lane adds them): missing/unreadable font files are skipped, so text
// falls back to the system font. Geometry checks here don't depend on the font.
const factory = nodeCanvasFactory();
const fonts = nodeFontResolver;

const tpl = (elements: Element[]): Template => ({ schema: 'p1l-template/1', id: 'test/codes', name: 'codes', media: { size: '30x50' }, elements } as Template);
const draw = async (...elements: Element[]) => (await render(tpl(elements), {}, { canvasFactory: factory, fonts, mode: 'print' })).bitmap;

/** Bounding box of ink inside [x0, x1) × [y0, y1). */
function inkBox(bm: Bitmap1, x0 = 0, y0 = 0, x1 = bm.width, y1 = bm.height) {
  let minX = Infinity, minY = Infinity, maxX = -1, maxY = -1, n = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    if (!getDot(bm, x, y)) continue;
    n++;
    minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1, n };
}

/** Runs of ink/paper along one row: [isInk, length][]. */
function runs(bm: Bitmap1, y: number, x0: number, x1: number): [number, number][] {
  const out: [number, number][] = [];
  for (let x = x0; x < x1; x++) {
    const v = getDot(bm, x, y);
    const last = out[out.length - 1];
    if (last && last[0] === v) last[1]++;
    else out.push([v, 1]);
  }
  return out;
}

const qrModules = (data: string, ecc: 'L' | 'M' | 'Q' | 'H' = 'M') => {
  const q = qrcode(0, ecc);
  q.addData(data, 'Byte');
  q.make();
  return q.getModuleCount();
};

describe('qr', () => {
  it('fixed module: exact size, anchored, module count matches qrcode-generator', async () => {
    const n = qrModules('PIPE L-001');
    const bm = await draw({ id: 'q', type: 'qr', data: 'PIPE L-001', x: 10, y: 10, w: 200, h: 200, module: 4, anchor: 'top-left' });
    const b = inkBox(bm);
    // Finder patterns sit in the corners, so the ink box is the full symbol; quiet zone 1 module = 4 dots.
    expect(b).toMatchObject({ x: 14, y: 14, w: n * 4, h: n * 4 });
  });

  it('auto module: largest integer module that fits incl. quiet zone, centred', async () => {
    const n = qrModules('https://example.com/a');
    const bm = await draw({ id: 'q', type: 'qr', data: 'https://example.com/a', x: 0, y: 0, w: 384, h: 200, quietZone: 2 });
    const m = Math.floor(200 / (n + 4));
    const b = inkBox(bm);
    expect([b.w, b.h]).toEqual([n * m, n * m]);
    expect(b.x).toBe(Math.round((384 - (n + 4) * m) / 2) + 2 * m);
    // Modules are whole dots: the top finder row is a run of exactly 7 modules of ink.
    expect(runs(bm, b.y, b.x, b.x + 7 * m + 1)[0]).toEqual([1, 7 * m]);
  });

  it('invert fills the quiet zone with ink and draws modules in paper', async () => {
    const n = qrModules('X');
    const bm = await draw({ id: 'q', type: 'qr', data: 'X', x: 0, y: 0, w: 384, h: 240, module: 3, invert: true, anchor: 'top-left' });
    expect(inkBox(bm)).toMatchObject({ x: 0, y: 0, w: (n + 2) * 3, h: (n + 2) * 3 });
    expect(getDot(bm, 1, 1)).toBe(1); // quiet zone is ink
    expect(getDot(bm, 4, 4)).toBe(0); // finder corner is paper
  });

  it('empty data draws nothing', async () => {
    expect(inkBox(await draw({ id: 'q', type: 'qr', data: '', x: 0, y: 0, w: 100, h: 100 })).n).toBe(0);
  });
});

describe('barcode', () => {
  it('code128: every bar and space is a whole multiple of the module', async () => {
    const data = 'PIPE L-001';
    const bm = await draw({ id: 'b', type: 'barcode', format: 'code128', data, x: 0, y: 0, w: 384, h: 120, showText: false });
    const sbs = (bwipjs.raw('code128', data, {})[0] as { sbs: number[] }).sbs;
    const total = sbs.reduce((a, v) => a + v, 0);
    const m = Math.floor(384 / (total + 20));
    const b = inkBox(bm);
    expect(b.w).toBe(total * m);
    expect(b.h).toBe(120);
    expect(runs(bm, 60, b.x, b.x + b.w).map(([, len]) => len)).toEqual(sbs.map((v) => v * m));
  });

  it('fixed module is honoured; too wide at module 1 is clipped to the box', async () => {
    const bm = await draw({ id: 'b', type: 'barcode', format: 'code39', data: 'ABC', x: 0, y: 0, w: 384, h: 60, module: 2, showText: false });
    const sbs = (bwipjs.raw('code39', 'ABC', {})[0] as { sbs: number[] }).sbs;
    const total = sbs.reduce((a, v) => a + v, 0) - (sbs.length % 2 ? 0 : sbs[sbs.length - 1]!); // minus trailing gap
    expect(inkBox(bm).w).toBe(total * 2);
    const long = await draw({ id: 'b', type: 'barcode', format: 'code128', data: 'X'.repeat(60), x: 50, y: 0, w: 100, h: 60, showText: false });
    const lb = inkBox(long);
    expect(lb.x).toBeGreaterThanOrEqual(50);
    expect(lb.x + lb.w).toBeLessThanOrEqual(150);
  });

  it('ean13: computes a missing check digit; a bad check digit or letters draw nothing', async () => {
    const ok = await draw({ id: 'b', type: 'barcode', format: 'ean13', data: '590123412345', x: 0, y: 0, w: 384, h: 120 });
    expect(inkBox(ok).n).toBeGreaterThan(0);
    const bad = await draw({ id: 'b', type: 'barcode', format: 'ean13', data: '5901234123458', x: 0, y: 0, w: 384, h: 120 });
    expect(inkBox(bad).n).toBe(0);
    const letters = await draw({ id: 'b', type: 'barcode', format: 'ean13', data: '59012341234AB', x: 0, y: 0, w: 384, h: 120 });
    expect(inkBox(letters).n).toBe(0);
  });

  it('ean13 with text: guard bars run longer than data bars, digits under the bars', async () => {
    const bm = await draw({ id: 'b', type: 'barcode', format: 'ean13', data: '5901234123457', x: 0, y: 0, w: 384, h: 120 });
    const m = Math.floor(384 / (95 + 20));
    const x0 = Math.round((384 - 115 * m) / 2) + 10 * m;
    const colHeight = (x: number) => { let h = 0; for (let y = 0; y < 120; y++) h += getDot(bm, x, y); return h; };
    expect(colHeight(x0)).toBeGreaterThan(colHeight(x0 + 3 * m + 1)); // left guard vs first data bar area
    expect(inkBox(bm, 0, 0, x0 - m, 120).n).toBeGreaterThan(0); // leading digit in the left quiet zone
  });

  it('datamatrix: square whole-dot modules, centred', async () => {
    const raw = bwipjs.raw('datamatrix', 'HELLO', {})[0] as { pixx: number; pixy: number };
    const bm = await draw({ id: 'b', type: 'barcode', format: 'datamatrix', data: 'HELLO', x: 0, y: 0, w: 384, h: 240 });
    const m = Math.floor(240 / (raw.pixy + 2));
    expect(inkBox(bm)).toMatchObject({ w: raw.pixx * m, h: raw.pixy * m, y: Math.round((240 - (raw.pixy + 2) * m) / 2) + m });
  });

  it('writes a sample sheet to test/out/codes.png', async () => {
    const res = await render(tpl([
      { id: 'q', type: 'qr', data: 'https://example.com/L-001', x: 4, y: 4, w: 112, h: 112 },
      { id: 'qi', type: 'qr', data: 'INV', x: 4, y: 124, w: 112, h: 112, invert: true },
      { id: 'c', type: 'barcode', format: 'code128', data: 'PIPE L-001', x: 124, y: 4, w: 256, h: 70 },
      { id: 'e', type: 'barcode', format: 'ean13', data: '5901234123457', x: 124, y: 82, w: 256, h: 76 },
      { id: 'u', type: 'barcode', format: 'upca', data: '03600029145', x: 124, y: 164, w: 180, h: 72 },
      { id: 'd', type: 'barcode', format: 'datamatrix', data: 'L-001', x: 310, y: 164, w: 70, h: 72 },
    ]), {}, { canvasFactory: factory, fonts, mode: 'preview', scale: 3 });
    mkdirSync('test/out', { recursive: true });
    writeFileSync('test/out/codes.png', (res.canvas as unknown as { toBuffer(t: string): Buffer }).toBuffer('image/png'));
  });
});
