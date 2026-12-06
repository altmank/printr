import { mkdir, writeFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { getDot, type Bitmap1 } from '../../src/bitmap.ts';
import { nodeCanvasFactory, nodeFontResolver } from '../../src/node/index.ts';
import { drawBitmap, render } from '../../src/render/render.ts';
import type { Element } from '../../src/schema/elements.ts';
import type { Template } from '../../src/schema/template.ts';

const factory = nodeCanvasFactory();
const fonts = nodeFontResolver;

const tpl = (elements: Element[], size = '30x50'): Template => ({ schema: 'p1l-template/1', id: 't', name: 'T', media: { size }, elements });
const draw = async (elements: Element[], size?: string): Promise<Bitmap1> =>
  (await render(tpl(elements, size), {}, { canvasFactory: factory, fonts, mode: 'print' })).bitmap;

const ink = (bm: Bitmap1, x0: number, y0: number, w: number, h: number): number => {
  let n = 0;
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) n += getDot(bm, x, y);
  return n;
};
const row = (bm: Bitmap1, y: number, x0: number, x1: number): string => {
  let s = '';
  for (let x = x0; x < x1; x++) s += getDot(bm, x, y) ? '#' : '.';
  return s;
};
const col = (bm: Bitmap1, x: number, y0: number, y1: number): string => {
  let s = '';
  for (let y = y0; y < y1; y++) s += getDot(bm, x, y) ? '#' : '.';
  return s;
};

describe('lines', () => {
  it('a 1-dot horizontal line is exactly one row, butt ends on the endpoints', async () => {
    const bm = await draw([{ id: 'l', type: 'line', x1: 10, y1: 20, x2: 100, y2: 20, stroke: 1 }]);
    expect(col(bm, 50, 17, 24)).toBe('...#...');
    expect(row(bm, 20, 8, 12)).toBe('..##');
    expect(row(bm, 20, 98, 102)).toBe('##..');
    expect(ink(bm, 0, 0, 384, 240)).toBe(90);
  });
  it('a 2-dot vertical line is exactly two columns', async () => {
    const bm = await draw([{ id: 'l', type: 'line', x1: 30, y1: 10, x2: 30, y2: 60, stroke: 2 }]);
    expect(row(bm, 30, 27, 33)).toBe('..##..');
    expect(ink(bm, 0, 0, 384, 240)).toBe(100);
  });
  it('dashed lines repeat every 5 × stroke (dash 3w, gap 2w)', async () => {
    const bm = await draw([{ id: 'l', type: 'line', x1: 0, y1: 50, x2: 200, y2: 50, stroke: 2, strokeStyle: 'dashed' }]);
    expect(row(bm, 50, 0, 30)).toBe('######....######....######....');
    expect(row(bm, 49, 0, 30)).toBe(row(bm, 50, 0, 30));
    expect(ink(bm, 0, 48, 200, 1) + ink(bm, 0, 51, 200, 1)).toBe(0);
  });
  it('dotted and custom dash arrays', async () => {
    const bm = await draw([
      { id: 'a', type: 'line', x1: 0, y1: 20, x2: 60, y2: 20, stroke: 2, strokeStyle: 'dotted' },
      { id: 'b', type: 'line', x1: 0, y1: 40, x2: 60, y2: 40, stroke: 1, strokeStyle: [5, 3] },
    ]);
    expect(row(bm, 20, 0, 18)).toBe('##....##....##....');
    expect(row(bm, 40, 0, 16)).toBe('#####...#####...');
  });
  it('draws every arrowhead kind beyond the shaft', async () => {
    for (const kind of ['arrow', 'open', 'triangle', 'dot', 'bar'] as const) {
      const bm = await draw([{ id: 'l', type: 'line', x1: 20, y1: 100, x2: 200, y2: 100, stroke: 2, arrowEnd: kind, arrowStart: kind }]);
      // A shaft alone is 2 rows; heads (size 8) reach at least 2 more rows either side near both ends.
      expect(ink(bm, 186, 96, 15, 3), kind).toBeGreaterThan(0);
      expect(ink(bm, 20, 96, 15, 3), kind).toBeGreaterThan(0);
      expect(ink(bm, 100, 96, 10, 3), kind).toBe(0);
      expect(ink(bm, 201, 90, 10, 20), `${kind} stays within the endpoint`).toBe(0);
    }
  });
});

describe('rect and ellipse', () => {
  it('a stroke-3 border is exactly 3 dots, inside the box', async () => {
    const bm = await draw([{ id: 'r', type: 'rect', x: 20, y: 20, w: 50, h: 40, stroke: 3 }]);
    expect(row(bm, 40, 18, 26)).toBe('..###...');
    expect(row(bm, 40, 64, 72)).toBe('...###..');
    expect(col(bm, 45, 18, 26)).toBe('..###...');
    expect(col(bm, 45, 54, 62)).toBe('...###..');
  });
  it('an element with neither fill nor stroke gets a 2-dot border', async () => {
    const bm = await draw([{ id: 'r', type: 'rect', x: 20, y: 20, w: 50, h: 40 }]);
    expect(row(bm, 40, 18, 24)).toBe('..##..');
  });
  it('double strokes: two lines with the gap between, inside the box', async () => {
    const bm = await draw([{ id: 'r', type: 'rect', x: 20, y: 20, w: 50, h: 40, stroke: 2, strokeStyle: 'double' }]);
    expect(row(bm, 40, 19, 28)).toBe('.##..##..');
  });
  it('sides draws only the listed borders', async () => {
    const bm = await draw([{ id: 'r', type: 'rect', x: 20, y: 20, w: 50, h: 40, stroke: 2, sides: ['bottom', 'left'] }]);
    expect(col(bm, 45, 18, 24)).toBe('......');
    expect(col(bm, 45, 56, 62)).toBe('..##..');
    expect(row(bm, 40, 18, 24)).toBe('..##..');
    expect(row(bm, 40, 66, 72)).toBe('......');
  });
  it('gray fills have the right ink coverage', async () => {
    const bm = await draw([
      { id: 'a', type: 'rect', x: 0, y: 0, w: 64, h: 64, fill: 'gray50' },
      { id: 'b', type: 'rect', x: 64, y: 0, w: 64, h: 64, fill: 'gray25' },
      { id: 'c', type: 'rect', x: 128, y: 0, w: 64, h: 64, fill: 'gray10' },
    ]);
    expect(ink(bm, 0, 0, 64, 64) / 4096).toBe(0.5);
    expect(ink(bm, 64, 0, 64, 64) / 4096).toBe(0.25);
    expect(ink(bm, 128, 0, 64, 64) / 4096).toBeCloseTo(0.1, 1);
  });
  it('adjacent gray rects line up seamlessly (patterns anchor to the label)', async () => {
    const split = await draw([
      { id: 'a', type: 'rect', x: 3, y: 5, w: 37, h: 50, fill: 'gray50' },
      { id: 'b', type: 'rect', x: 40, y: 5, w: 41, h: 50, fill: 'gray50' },
    ]);
    const whole = await draw([{ id: 'a', type: 'rect', x: 3, y: 5, w: 78, h: 50, fill: 'gray50' }]);
    expect(Buffer.from(split.data).equals(Buffer.from(whole.data))).toBe(true);
  });
  it('every named pattern draws some ink and leaves some paper', async () => {
    for (const fill of ['hatch', 'hatch-reverse', 'crosshatch', 'dots', 'stripes-h', 'stripes-v', 'checker'] as const) {
      const bm = await draw([{ id: 'a', type: 'rect', x: 0, y: 0, w: 64, h: 64, fill }]);
      const n = ink(bm, 0, 0, 64, 64) / 4096;
      expect(n, fill).toBeGreaterThan(0.08);
      expect(n, fill).toBeLessThan(0.6);
    }
  });
  it('stripes-h are horizontal: width 2, gap 4', async () => {
    const bm = await draw([{ id: 'a', type: 'rect', x: 0, y: 0, w: 32, h: 32, fill: { pattern: 'stripes', width: 2, gap: 4 } }]);
    expect(col(bm, 5, 0, 12)).toBe('##....##....');
    expect(row(bm, 0, 0, 32)).toBe('#'.repeat(32));
  });
  it('a white fill knocks out a black rect below it', async () => {
    const bm = await draw([
      { id: 'a', type: 'rect', x: 0, y: 0, w: 100, h: 100, fill: 'black' },
      { id: 'b', type: 'rect', x: 20, y: 20, w: 20, h: 20, fill: 'white' },
    ]);
    expect(getDot(bm, 10, 10)).toBe(1);
    expect(ink(bm, 20, 20, 20, 20)).toBe(0);
    expect(getDot(bm, 40, 30)).toBe(1);
  });
  it('an ellipse stroke stays inside its box', async () => {
    const bm = await draw([{ id: 'e', type: 'ellipse', x: 20, y: 20, w: 80, h: 50, stroke: 3 }]);
    expect(row(bm, 45, 18, 25)).toBe('..###..');
    expect(ink(bm, 0, 0, 384, 20) + ink(bm, 0, 70, 384, 170) + ink(bm, 0, 0, 20, 240) + ink(bm, 100, 0, 284, 240)).toBe(0);
  });
});

describe('shapes', () => {
  const kinds = ['triangle', 'diamond', 'pentagon', 'hexagon', 'octagon', 'star', 'chevron', 'arrow', 'warning',
    'parallelogram', 'trapezoid', 'flag', 'checkbox', 'polygon'] as const;
  it('every kind draws ink inside its box and none outside', async () => {
    for (const shape of kinds) {
      for (const fill of [undefined, 'black'] as const) {
        const bm = await draw([{ id: 's', type: 'shape', shape, x: 40, y: 30, w: 120, h: 90, ...(fill ? { fill } : {}), checked: true }]);
        const inside = ink(bm, 40, 30, 120, 90);
        expect(inside, `${shape} ${fill}`).toBeGreaterThan(fill ? 2000 : 200);
        expect(ink(bm, 0, 0, 384, 240) - inside, `${shape} ${fill} outside`).toBe(0);
      }
    }
  });
  it('custom polygon points are fractions of the box', async () => {
    const bm = await draw([{ id: 's', type: 'shape', shape: 'polygon', x: 0, y: 0, w: 100, h: 100, fill: 'black', points: [[0, 0], [1, 0], [0, 1]] }]);
    expect(getDot(bm, 10, 10)).toBe(1);
    expect(getDot(bm, 90, 90)).toBe(0);
  });
});

it('the same painters run in smooth preview mode', async () => {
  const r = await render(tpl([
    { id: 'a', type: 'rect', x: 10, y: 10, w: 60, h: 40, fill: 'hatch', strokeStyle: 'double' },
    { id: 'b', type: 'shape', shape: 'star', x: 80, y: 10, w: 60, h: 60, fill: 'gray50' },
    { id: 'c', type: 'line', x1: 150, y1: 20, x2: 300, y2: 60, arrowEnd: 'arrow', strokeStyle: 'dotted', stroke: 3 },
  ]), {}, { canvasFactory: factory, fonts, mode: 'preview', smooth: true, scale: 3 });
  expect(r.canvas.width).toBe(384 * 3);
  const px = r.canvas.getContext('2d')!.getImageData(0, 0, r.canvas.width, r.canvas.height).data;
  expect(px.some((v, i) => i % 4 === 0 && v < 128)).toBe(true);
});

it('writes a sheet of shapes, fills and strokes to test/out/shapes.png', async () => {
  const fills = ['gray10', 'gray25', 'gray50', 'gray75', 'hatch', 'hatch-reverse', 'crosshatch', 'dots', 'stripes-h', 'stripes-v', 'checker'] as const;
  const styles = ['solid', 'dashed', 'dotted', 'double', 'dash-dot'] as const;
  const heads = ['none', 'arrow', 'open', 'triangle', 'dot', 'bar'] as const;
  const kinds = ['triangle', 'diamond', 'pentagon', 'hexagon', 'octagon', 'star', 'chevron', 'arrow', 'warning',
    'parallelogram', 'trapezoid', 'flag', 'checkbox', 'polygon'] as const;
  const labels: Element[][] = [
    [
      ...fills.map((fill, i): Element => ({ id: `f${i}`, type: 'rect', x: 8 + (i % 4) * 94, y: 8 + Math.floor(i / 4) * 64, w: 86, h: 56, fill, stroke: 2, radius: i % 2 ? 8 : 0 })),
      { id: 'p1', type: 'rect', x: 8 + 3 * 94, y: 136, w: 86, h: 56, fill: { pattern: 'hatch', width: 3, gap: 3, angle: 30 } },
      ...styles.map((strokeStyle, i): Element => ({ id: `s${i}`, type: 'rect', x: 8 + i * 75, y: 204, w: 67, h: 40, stroke: 2, strokeStyle, radius: i === 4 ? 'pill' : 0 })),
      ...styles.map((strokeStyle, i): Element => ({ id: `e${i}`, type: 'ellipse', x: 8 + i * 75, y: 252, w: 67, h: 40, stroke: 3, strokeStyle })),
      ...heads.map((h, i): Element => ({ id: `l${i}`, type: 'line', x1: 20, y1: 316 + i * 22, x2: 180, y2: 316 + i * 22, stroke: 2, arrowStart: h, arrowEnd: h })),
      ...heads.map((h, i): Element => ({ id: `m${i}`, type: 'line', x1: 210 + i * 28, y1: 310, x2: 230 + i * 28, y2: 440, stroke: 3, cap: 'round', arrowEnd: h, strokeStyle: i % 2 ? 'dashed' : 'solid' })),
      { id: 'x', type: 'rect', x: 8, y: 456, w: 368, h: 160, fill: 'black', radius: 12 },
      { id: 'y', type: 'ellipse', x: 30, y: 476, w: 120, h: 120, fill: 'white', stroke: 4, strokeStyle: 'dashed' },
      { id: 'z', type: 'rect', x: 170, y: 476, w: 186, h: 120, fill: 'gray50', stroke: 3, strokeColor: 'white', strokeStyle: 'double', radius: 16 },
    ],
    [
      ...kinds.map((shape, i): Element => ({ id: `k${i}`, type: 'shape', shape, x: 8 + (i % 4) * 94, y: 8 + Math.floor(i / 4) * 80, w: 86, h: 72, checked: true })),
      ...kinds.map((shape, i): Element => ({ id: `K${i}`, type: 'shape', shape, x: 8 + (i % 4) * 94, y: 336 + Math.floor(i / 4) * 72, w: 86, h: 64, fill: i % 3 ? 'black' : 'gray50', stroke: i % 3 ? 0 : 2, radius: i % 2 ? 6 : undefined, checked: true } as Element)),
    ],
  ];
  const bms = await Promise.all(labels.map((els) => draw(els, '50x80')));
  const gap = 16;
  const sheet = factory.create(bms.length * (384 + gap) + gap, 624 + 2 * gap);
  const ctx = sheet.getContext('2d')!;
  ctx.fillStyle = '#888';
  ctx.fillRect(0, 0, sheet.width, sheet.height);
  bms.forEach((bm, i) => drawBitmap(ctx, bm, 1, gap + i * (384 + gap), gap, '#000', '#fff'));
  await mkdir(new URL('../out/', import.meta.url), { recursive: true });
  await writeFile(new URL('../out/shapes.png', import.meta.url), await (sheet as unknown as { encode(f: 'png'): Promise<Buffer> }).encode('png'));
});
