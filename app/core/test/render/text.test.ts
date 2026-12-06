import { mkdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getDot, type Bitmap1 } from '../../src/bitmap.ts';
import { fontFamilyName, resolveFont } from '../../src/fonts/load.ts';
import { nodeCanvasFactory, nodeFontResolver } from '../../src/node/index.ts';
import { render } from '../../src/render/render.ts';
import { measureText } from '../../src/render/text.ts';
import type { TextElement } from '../../src/schema/elements.ts';
import type { Template } from '../../src/schema/template.ts';

const factory = nodeCanvasFactory();
type TextIn = Omit<TextElement, 'type' | 'id'> & { id?: string };
const tpl = (els: TextIn[]): Template => ({
  schema: 'p1l-template/1', id: 't', name: 'T', media: { size: '30x50' },
  elements: els.map((e, i) => ({ id: `t${i}`, type: 'text', ...e }) as TextElement),
});
const draw = async (...els: TextIn[]) => (await render(tpl(els), {}, { canvasFactory: factory, fonts: nodeFontResolver, mode: 'print' }));
const bitmap = async (...els: TextIn[]) => (await draw(...els)).bitmap;

/** Ink bounds (inclusive) and dot count inside a region. */
function ink(bm: Bitmap1, r = { x: 0, y: 0, w: bm.width, h: bm.height }) {
  let [x0, y0, x1, y1, n] = [Infinity, Infinity, -1, -1, 0];
  for (let y = r.y; y < r.y + r.h; y++) {
    for (let x = r.x; x < r.x + r.w; x++) {
      if (!getDot(bm, x, y)) continue;
      n++;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
  }
  return { x0, y0, x1, y1, n };
}
/** Runs of rows that contain ink. */
function bands(bm: Bitmap1): [number, number][] {
  const out: [number, number][] = [];
  for (let y = 0; y < bm.height; y++) {
    let on = false;
    for (let x = 0; x < bm.width && !on; x++) on = getDot(bm, x, y) === 1;
    const last = out[out.length - 1];
    if (on && last && last[1] === y - 1) last[1] = y;
    else if (on) out.push([y, y]);
  }
  return out;
}

describe('text painter', () => {
  it('shrink fit keeps text inside the box', async () => {
    const box = { x: 20, y: 20, w: 200, h: 60 };
    const bm = await bitmap({ ...box, text: 'VERY LONG PRODUCT NAME', size: 80, fit: 'shrink' });
    const b = ink(bm);
    expect(b.x0).toBeGreaterThanOrEqual(box.x);
    expect(b.x1).toBeLessThan(box.x + box.w);
    expect(b.y0).toBeGreaterThanOrEqual(box.y);
    expect(b.y1).toBeLessThan(box.y + box.h);
    expect(b.x1 - b.x0).toBeGreaterThan(box.w * 0.85); // shrunk only as far as needed
  });

  it('cap box centres capitals vertically within 1 dot', async () => {
    for (const size of [24, 40, 63]) {
      const bm = await bitmap({ x: 10, y: 50, w: 300, h: 101, text: 'HELLO', size, valign: 'middle', align: 'center' });
      const b = ink(bm);
      expect(Math.abs((b.y0 + b.y1 + 1) / 2 - 100.5)).toBeLessThanOrEqual(1);
      expect(Math.abs((b.x0 + b.x1 + 1) / 2 - 160)).toBeLessThanOrEqual(2);
    }
  });

  it('wraps, stops at maxLines and ends with an ellipsis', async () => {
    const text = 'THE QUICK BROWN FOX JUMPS OVER THE LAZY DOG AGAIN AND AGAIN';
    const bm = await bitmap({ x: 20, y: 20, w: 200, h: 200, text, size: 28, wrap: true, maxLines: 2, ellipsis: true, valign: 'top' });
    const rows = bands(bm);
    expect(rows).toHaveLength(2);
    const b = ink(bm);
    expect(b.x1).toBeLessThan(220);
    // The last three inked columns of line 2 belong to "…": ink only in the bottom third of the cap height.
    const [top2, bot2] = rows[1]!;
    const line2 = ink(bm, { x: 0, y: top2, w: 384, h: bot2 - top2 + 1 });
    const tail = ink(bm, { x: line2.x1 - 2, y: top2, w: 3, h: bot2 - top2 + 1 });
    expect(tail.y0).toBeGreaterThan(top2 + (bot2 - top2) * 0.6);
  });

  it('a single line that cannot fit at minSize is ellipsized and clipped to the box', async () => {
    const bm = await bitmap({ x: 20, y: 20, w: 120, h: 40, text: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', size: 30, fit: 'shrink', minSize: 20, ellipsis: true });
    const b = ink(bm);
    expect(b.x0).toBeGreaterThanOrEqual(20);
    expect(b.x1).toBeLessThan(140);
  });

  it('invert draws a black box with white text', async () => {
    const box = { x: 20, y: 20, w: 200, h: 80 };
    const bm = await bitmap({ ...box, text: 'AB', size: 48, invert: true, align: 'center', radius: 10 });
    expect(getDot(bm, 40, 30)).toBe(1);
    expect(getDot(bm, 21, 21)).toBe(0); // rounded corner
    expect(getDot(bm, 10, 10)).toBe(0);
    const inside = ink(bm, box).n / (box.w * box.h);
    expect(inside).toBeGreaterThan(0.7);
    expect(inside).toBeLessThan(0.99);
  });

  it('white text knocks out of a black text box drawn earlier', async () => {
    const bm = await bitmap(
      { x: 0, y: 0, w: 200, h: 80, text: ' ', invert: true },
      { x: 0, y: 0, w: 200, h: 80, text: 'MM', size: 48, color: 'white', align: 'center' },
    );
    const box = ink(bm, { x: 0, y: 0, w: 200, h: 80 });
    expect(box.n).toBeLessThan(200 * 80 * 0.95);
    expect(box.n).toBeGreaterThan(200 * 80 * 0.6);
  });

  it('heavier weights put down more ink', async () => {
    const at = async (weight: TextElement['weight']) => ink(await bitmap({ x: 10, y: 10, w: 360, h: 80, text: 'Weight 123', size: 48, weight })).n;
    const regular = await at(400);
    const bold = await at('bold');
    const black = await at(900);
    expect(bold).toBeGreaterThan(regular * 1.25);
    expect(black).toBeGreaterThan(bold * 1.1);
  });

  it('measureText agrees with the drawn ink width', async () => {
    const ctx = factory.create(1, 1).getContext('2d')!;
    const fam = (id: string | undefined, w: number) => { const f = resolveFont(id, w); return fontFamilyName(f.id, f.weight); };
    const cases: TextIn[] = [
      { text: 'PIPE L-001', size: 40 },
      { text: 'Kitchen jar', size: 32, font: 'nunito', weight: 800 },
      { text: 'MONO 42', size: 36, font: 'jetbrains-mono', letterSpacing: 4 },
      { text: 'Rice **Basmati** 1kg', size: 30, markup: true },
    ];
    for (const c of cases) {
      const el = { id: 'm', type: 'text', ...c } as TextElement;
      const b = ink(await bitmap({ ...c, x: 10, y: 10, w: 370, h: 100 })); // also loads this font
      const m = measureText(ctx, fam, el, c.text, undefined);
      expect(Math.abs(b.x1 - b.x0 + 1 - m.w)).toBeLessThanOrEqual(3);
      if (!/[a-z]/.test(c.text)) expect(Math.abs(b.y1 - b.y0 + 1 - m.h)).toBeLessThanOrEqual(1); // cap box: caps only
    }
  });

  it('markup spans are bolder and wider than plain text', async () => {
    const plain = ink(await bitmap({ x: 10, y: 10, w: 370, h: 80, text: 'Rice **Basmati** 1kg', size: 32 }));
    const marked = ink(await bitmap({ x: 10, y: 10, w: 370, h: 80, text: 'Rice **Basmati** 1kg', size: 32, markup: true }));
    expect(marked.n).toBeGreaterThan(plain.n * 0.9); // the plain one also draws the asterisks
    expect(marked.x1 - marked.x0).toBeLessThan(plain.x1 - plain.x0);
    const bold = ink(await bitmap({ x: 10, y: 10, w: 370, h: 80, text: 'Rice Basmati 1kg', size: 32, weight: 700 }));
    const reg = ink(await bitmap({ x: 10, y: 10, w: 370, h: 80, text: 'Rice Basmati 1kg', size: 32 }));
    expect(marked.n).toBeGreaterThan(reg.n);
    expect(marked.n).toBeLessThan(bold.n);
  });

  it('letterSpacing widens by spacing × gaps', async () => {
    const w0 = ink(await bitmap({ x: 10, y: 10, w: 370, h: 80, text: 'ABCDE', size: 32 }));
    const w1 = ink(await bitmap({ x: 10, y: 10, w: 370, h: 80, text: 'ABCDE', size: 32, letterSpacing: 6 }));
    expect(Math.abs(w1.x1 - w1.x0 - (w0.x1 - w0.x0) - 24)).toBeLessThanOrEqual(1);
  });

  it('justify fills the width on every line but the last', async () => {
    const bm = await bitmap({ x: 20, y: 10, w: 300, h: 220, text: 'AAA BB CCCC D EE FFF GG HHHH II JJ KKK', size: 30, wrap: true, align: 'justify', valign: 'top' });
    const rows = bands(bm);
    expect(rows.length).toBeGreaterThanOrEqual(2);
    for (const [i, [a, b]] of rows.entries()) {
      const r = ink(bm, { x: 0, y: a, w: 384, h: b - a + 1 });
      expect(r.x0).toBeLessThanOrEqual(23);
      if (i < rows.length - 1) expect(r.x1).toBeGreaterThanOrEqual(316);
    }
  });

  it('underline and strike are whole-dot bars across the line', async () => {
    const bm = await bitmap({ x: 20, y: 20, w: 300, h: 80, text: 'UNDER', size: 40, underline: true, strike: true });
    const b = ink(bm);
    const full = (y: number) => { for (let x = b.x0; x <= b.x1; x++) if (!getDot(bm, x, y)) return false; return true; };
    const solidRows = Array.from({ length: b.y1 - b.y0 + 1 }, (_, i) => b.y0 + i).filter(full);
    expect(solidRows.length).toBeGreaterThanOrEqual(4); // two bars, ~3 dots each
    expect(solidRows.at(-1)).toBe(b.y1); // underline is the lowest ink
  });

  it('writes a sample label for eyeballing', async () => {
    const r = await draw(
      { x: 0, y: 0, w: 384, h: 64, text: 'Basmati Rice', size: 60, weight: 800, fit: 'shrink', invert: true, align: 'center', padding: [0, 12], radius: 12 },
      { x: 12, y: 76, w: 360, h: 34, text: 'Long grain · **2 kg** · Lot L-0042', size: 26, markup: true, fit: 'shrink' },
      { x: 12, y: 116, w: 220, h: 60, text: 'Store in a cool, dry place. Use within twelve months of opening the jar.', size: 18, wrap: true, maxLines: 3, ellipsis: true, valign: 'top', lineHeight: 1.1 },
      { x: 244, y: 116, w: 128, h: 60, text: 'NO. 17', size: 48, font: 'oswald', weight: 700, fit: 'fill', align: 'right' },
      { x: 12, y: 186, w: 180, h: 40, text: 'Best before', size: 22, italic: true, underline: true },
      { x: 196, y: 186, w: 176, h: 40, text: '12 DEC 2027', size: 26, font: 'jetbrains-mono', weight: 700, letterSpacing: 1, align: 'right', strike: false },
    );
    const dir = new URL('../out/', import.meta.url);
    mkdirSync(dir, { recursive: true });
    const png = (r.canvas as unknown as { encode(f: 'png'): Promise<Buffer> }).encode('png');
    writeFileSync(new URL('text-sample.png', dir), await png);
    expect(r.bitmap.width).toBe(384);
    const stress = tpl([
      { x: 8, y: 8, w: 368, h: 44, text: 'a very long title that will not fit at all here', size: 40, transform: 'title', fit: 'shrink', minSize: 28, ellipsis: true, weight: 700 },
      { x: 8, y: 58, w: 176, h: 112, text: 'Justified text spreads the words of every line except the last one evenly across.', size: 17, wrap: true, align: 'justify', valign: 'top', font: 'roboto-slab' },
      { x: 196, y: 58, w: 180, h: 50, text: 'PILL', size: 30, invert: true, radius: 'pill', align: 'center', textBox: 'em', font: 'barlow-condensed', weight: 800, letterSpacing: 3 },
      { x: 196, y: 116, w: 180, h: 54, text: 'Grow me', size: 10, fit: 'grow', align: 'center', font: 'archivo-black' },
      { x: 8, y: 178, w: 368, h: 54, text: 'Første **Ærø** kød · Łódź – ½ ℃', size: 30, markup: true, align: 'center', font: 'nunito', underline: true, strike: true },
    ]);
    const smooth = await render(stress, {}, { canvasFactory: factory, fonts: nodeFontResolver, mode: 'preview', smooth: true, scale: 2 });
    const print = await render(stress, {}, { canvasFactory: factory, fonts: nodeFontResolver, mode: 'print' });
    for (const [name, c] of [['text-stress-smooth.png', smooth.canvas], ['text-stress-print.png', print.canvas]] as const) {
      writeFileSync(new URL(name, dir), await (c as unknown as { encode(f: 'png'): Promise<Buffer> }).encode('png'));
    }
  });
});

describe('fit never splits words to grow', () => {
  /** Number of separate horizontal ink bands = rendered lines (caps only, so no descender overlap). */
  const bands = (bm: Bitmap1) => {
    let n = 0;
    let inBand = false;
    for (let y = 0; y < bm.height; y++) {
      let any = false;
      for (let x = 0; x < bm.width && !any; x++) any = getDot(bm, x, y) === 1;
      if (any && !inBand) n++;
      inBand = any;
    }
    return n;
  };
  for (const [text, expected] of [['SPARES', 1], ['CHRISTMAS LIGHTS', 2], ['BATTERIES', 1]] as const) {
    it(`"${text}" → ${expected} line(s)`, async () => {
      const t: Template = {
        schema: 'p1l-template/1', id: 'w', name: 'W', media: { size: '30x50' },
        elements: [{ type: 'text', id: 't', x: 8, y: 8, w: 200, h: 224, text, fit: 'fill', wrap: true, weight: 900 }],
      };
      const { bitmap } = await render(t, {}, { canvasFactory: nodeCanvasFactory(), fonts: nodeFontResolver, mode: 'print' });
      expect(bands(bitmap)).toBe(expected);
    });
  }
});

describe('preview scale', () => {
  const t = tpl([{ x: 8, y: 8, w: 368, h: 100, text: 'Zoom', size: 60 }]);
  const size = (c: unknown) => [(c as { width: number }).width, (c as { height: number }).height];
  const opts = { canvasFactory: factory, fonts: nodeFontResolver, mode: 'preview' as const };

  it('smooth takes fractional scales (screen zoom × DPR); dots round to whole numbers', async () => {
    const smooth = await render(t, {}, { ...opts, smooth: true, scale: 1.25 });
    expect(size(smooth.canvas)).toEqual([480, 300]);
    expect(size((await render(t, {}, { ...opts, scale: 1.25 })).canvas)).toEqual([384, 240]);
    const print = await render(t, {}, { ...opts, mode: 'print' });
    expect(smooth.bitmap.data).toEqual(print.bitmap.data); // same layout and print bitmap at any preview scale
    await expect(render(t, {}, { ...opts, scale: 0 })).rejects.toThrow(RangeError);
  });
});

describe('fitGroup', () => {
  const col = (text: string, x: number, extra: Partial<TextIn> = {}): TextIn => ({ x, y: 60, w: 120, h: 80, text, fit: 'fill', weight: 800, ...extra });
  const sizes = async (els: TextIn[]) => [...(await draw(...els)).text.values()].map((r) => r.size);

  it('members print at the smallest size any of them fits at', async () => {
    const [hall, landing, porch] = await sizes([col('HALL', 0), col('LANDING', 128), col('PORCH', 256)]);
    expect(hall).toBeGreaterThan(landing!);
    const grouped = await sizes([col('HALL', 0, { fitGroup: 'g' }), col('LANDING', 128, { fitGroup: 'g' }), col('PORCH', 256, { fitGroup: 'g' })]);
    expect(grouped).toEqual([landing, landing, landing]);
    expect(porch).toBeGreaterThan(landing!);
  });

  it('groups are separate by name, and empty or hidden members do not count', async () => {
    const r = await sizes([col('HALL', 0, { fitGroup: 'a' }), col('LANDING', 128, { fitGroup: 'b' }), col('', 256, { fitGroup: 'a' })]);
    const [alone] = await sizes([col('HALL', 0)]);
    expect(r[0]).toBe(alone);
    const hidden = await sizes([col('HALL', 0, { fitGroup: 'a' }), col('LANDING', 128, { fitGroup: 'a', hidden: true })]);
    expect(hidden[0]).toBe(alone);
  });
});

describe('smooth preview regressions', () => {
  const darkPixels = (c: unknown) => {
    const cv = c as { width: number; height: number; getContext(t: '2d'): { getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray } } };
    const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i]! < 128) n++;
    return n;
  };

  it('draws text (not only when text reports are collected)', async () => {
    const t = tpl([{ x: 8, y: 8, w: 368, h: 100, text: 'Boiler room B2', size: 40 }]);
    const opts = { canvasFactory: factory, fonts: nodeFontResolver, mode: 'preview' as const, scale: 2 };
    const dots = darkPixels((await render(t, {}, opts)).canvas);
    const smooth = darkPixels((await render(t, {}, { ...opts, smooth: true })).canvas);
    expect(smooth).toBeGreaterThan(dots * 0.7);
  });

  it('reports elements that could not be drawn', async () => {
    const t: Template = {
      schema: 'p1l-template/1', id: 't', name: 'T', media: { size: '30x50' },
      elements: [
        { id: 'q', type: 'qr', x: 0, y: 0, w: 100, h: 100, data: 'x'.repeat(4000) },
        { id: 'i', type: 'icon', icon: 'lucide:no-such-icon', x: 120, y: 0, w: 40, h: 40 },
      ],
    };
    const r = await render(t, {}, { canvasFactory: factory, fonts: nodeFontResolver, mode: 'print' });
    expect(r.issues.map((i) => i.path)).toEqual(['elements[0]', 'elements[1]']);
  });
});
