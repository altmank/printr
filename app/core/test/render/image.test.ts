import { mkdirSync, writeFileSync } from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { describe, expect, it } from 'vitest';
import { getDot, type Bitmap1 } from '../../src/bitmap.ts';
import { nodeCanvasFactory, nodeFontResolver } from '../../src/node/index.ts';
import { render } from '../../src/render/render.ts';
import type { Element } from '../../src/schema/elements.ts';
import type { Template } from '../../src/schema/template.ts';

const factory = nodeCanvasFactory();
const fonts = nodeFontResolver;
const tpl = (elements: Element[]): Template => ({ schema: 'p1l-template/1', id: 'test/image', name: 'image', media: { size: '30x50' }, elements } as Template);
const draw = async (...elements: Element[]) => (await render(tpl(elements), {}, { canvasFactory: factory, fonts, mode: 'print' })).bitmap;

function inkBox(bm: Bitmap1, x0 = 0, y0 = 0, x1 = bm.width, y1 = bm.height) {
  let minX = Infinity, minY = Infinity, maxX = -1, maxY = -1, n = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    if (!getDot(bm, x, y)) continue;
    n++;
    minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1, n };
}

/** PNG data URI drawn by `paint` on a w×h canvas. */
function png(w: number, h: number, paint: (ctx: ReturnType<ReturnType<typeof createCanvas>['getContext']>) => void): string {
  const c = createCanvas(w, h);
  paint(c.getContext('2d'));
  return `data:image/png;base64,${c.toBuffer('image/png').toString('base64')}`;
}
const solid = (w: number, h: number) => png(w, h, (ctx) => { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h); });
const gray = png(64, 64, (ctx) => { ctx.fillStyle = '#808080'; ctx.fillRect(0, 0, 64, 64); });

describe('image', () => {
  it('contain: a 2:1 black image fills the box width, centred vertically', async () => {
    const b = inkBox(await draw({ id: 'i', type: 'image', src: solid(200, 100), x: 10, y: 20, w: 300, h: 200, dither: 'threshold' }));
    expect(b).toMatchObject({ x: 10, w: 300, h: 150, y: 45 });
  });

  it('cover: fills the box exactly (clipped), stretch too', async () => {
    expect(inkBox(await draw({ id: 'i', type: 'image', src: solid(200, 100), x: 10, y: 20, w: 120, h: 200, fit: 'cover' })))
      .toMatchObject({ x: 10, y: 20, w: 120, h: 200 });
    expect(inkBox(await draw({ id: 'i', type: 'image', src: solid(30, 90), x: 0, y: 0, w: 384, h: 50, fit: 'stretch' })))
      .toMatchObject({ x: 0, y: 0, w: 384, h: 50 });
  });

  it('crop picks a fraction of the source before fitting', async () => {
    // Left half black, right half white; crop to the right half → no ink.
    const half = png(100, 100, (ctx) => { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 100, 100); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, 50, 100); });
    expect(inkBox(await draw({ id: 'i', type: 'image', src: half, x: 0, y: 0, w: 100, h: 100, crop: { x: 0.5, y: 0, w: 0.5, h: 1 } })).n).toBe(0);
    expect(inkBox(await draw({ id: 'i', type: 'image', src: half, x: 0, y: 0, w: 100, h: 100, crop: { x: 0, y: 0, w: 0.5, h: 1 } })).n).toBe(5000);
  });

  it('gray with atkinson gives intermediate coverage; threshold and invert are passed through', async () => {
    const cov = async (el: Partial<Element>) => inkBox(await draw({ id: 'i', type: 'image', src: gray, x: 0, y: 0, w: 100, h: 100, ...el } as Element)).n / 10000;
    const a = await cov({});
    expect(a).toBeGreaterThan(0.2);
    expect(a).toBeLessThan(0.8);
    expect(await cov({ dither: 'threshold', threshold: 100 })).toBe(0); // 128 > 100 → paper
    expect(await cov({ dither: 'threshold', threshold: 200 })).toBe(1);
    expect(await cov({ src: solid(10, 10), invert: true })).toBe(0); // black inverted → paper
  });

  it('SVG data URI is rasterised at the final size and thresholded by default', async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect x="0" y="0" width="5" height="10" fill="#000"/></svg>';
    const b = inkBox(await draw({ id: 'i', type: 'image', src: `data:image/svg+xml,${encodeURIComponent(svg)}`, x: 0, y: 0, w: 200, h: 200 }));
    expect(b).toMatchObject({ x: 0, y: 0, w: 100, h: 200, n: 20000 });
  });

  it('a missing image draws nothing and does not throw', async () => {
    expect(inkBox(await draw({ id: 'i', type: 'image', src: 'data:image/png;base64,AAAA', x: 0, y: 0, w: 50, h: 50 })).n).toBe(0);
  });
});

describe('icon', () => {
  it('draws ink inside the box (minus padding), centred and square', async () => {
    const b = inkBox(await draw({ id: 'c', type: 'icon', icon: 'lucide:home', x: 100, y: 20, w: 200, h: 120, padding: 10 }));
    expect(b.n).toBeGreaterThan(500);
    expect(b.x).toBeGreaterThanOrEqual(150);
    expect(b.x + b.w).toBeLessThanOrEqual(250);
    expect(b.y).toBeGreaterThanOrEqual(30);
    expect(b.y + b.h).toBeLessThanOrEqual(130);
  });

  it('strokeWidth thickens the strokes', async () => {
    const n = async (strokeWidth: number) => inkBox(await draw({ id: 'c', type: 'icon', icon: 'lucide:circle', x: 0, y: 0, w: 200, h: 200, strokeWidth })).n;
    expect(await n(4)).toBeGreaterThan((await n(1)) * 2);
  });

  it('invert fills the box with ink and knocks the icon out; white draws paper; unknown draws nothing', async () => {
    const inv = await draw({ id: 'c', type: 'icon', icon: 'mdi:flash', x: 0, y: 0, w: 100, h: 100, invert: true });
    const b = inkBox(inv);
    expect(b).toMatchObject({ x: 0, y: 0, w: 100, h: 100 });
    expect(b.n).toBeLessThan(9000);
    expect(inkBox(await draw({ id: 'c', type: 'icon', icon: 'mdi:flash', x: 0, y: 0, w: 100, h: 100, color: 'white' })).n).toBe(0);
    expect(inkBox(await draw({ id: 'c', type: 'icon', icon: 'lucide:no-such-icon', x: 0, y: 0, w: 100, h: 100 })).n).toBe(0);
  });

  it('takes the id from a filled placeholder; an empty or unknown value draws nothing', async () => {
    const el = { id: 'c', type: 'icon', icon: '{icon}', x: 0, y: 0, w: 100, h: 100 } as Element;
    const t = { ...tpl([el]), fields: [{ id: 'icon', label: 'Icon', type: 'text' }] } as Template;
    const run = async (icon: string) => inkBox((await render(t, { icon }, { canvasFactory: factory, fonts, mode: 'print' })).bitmap).n;
    expect(await run('lucide:home')).toBeGreaterThan(200);
    expect(await run('')).toBe(0);
    expect(await run('lucide:nope')).toBe(0);
  });

  it('writes a sample sheet to test/out/image.png', async () => {
    const grad = png(256, 64, (ctx) => {
      const g = ctx.createLinearGradient(0, 0, 256, 0);
      g.addColorStop(0, '#fff'); g.addColorStop(1, '#000');
      ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 64);
    });
    const disc = png(128, 128, (ctx) => {
      const g = ctx.createRadialGradient(50, 45, 5, 64, 64, 64);
      g.addColorStop(0, '#eee'); g.addColorStop(1, '#222');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(64, 64, 62, 0, Math.PI * 2); ctx.fill();
    });
    const res = await render(tpl([
      { id: 'g1', type: 'image', src: grad, x: 4, y: 4, w: 376, h: 36, fit: 'stretch' },
      { id: 'g2', type: 'image', src: grad, x: 4, y: 44, w: 376, h: 36, fit: 'stretch', dither: 'floyd-steinberg' },
      { id: 'd', type: 'image', src: disc, x: 4, y: 88, w: 100, h: 100 },
      { id: 'i1', type: 'icon', icon: 'lucide:flame', x: 112, y: 88, w: 64, h: 64 },
      { id: 'i2', type: 'icon', icon: 'tabler:bolt', x: 180, y: 88, w: 64, h: 64, strokeWidth: 3 },
      { id: 'i3', type: 'icon', icon: 'mdi:water', x: 248, y: 88, w: 64, h: 64, invert: true, radius: 10, padding: 8 },
      { id: 'i4', type: 'icon', icon: 'lucide:home', x: 316, y: 88, w: 64, h: 64 },
      { id: 'i5', type: 'icon', icon: 'mdi:alert', x: 112, y: 160, w: 76, h: 76 },
      { id: 'i6', type: 'icon', icon: 'lucide:snowflake', x: 196, y: 196, w: 40, h: 40 },
      { id: 'i7', type: 'icon', icon: 'lucide:recycle', x: 244, y: 196, w: 24, h: 24 },
    ] as Element[]), {}, { canvasFactory: factory, fonts, mode: 'preview', scale: 3 });
    mkdirSync('test/out', { recursive: true });
    writeFileSync('test/out/image.png', (res.canvas as unknown as { toBuffer(t: string): Buffer }).toBuffer('image/png'));
  });
});
