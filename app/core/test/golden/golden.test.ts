/**
 * Golden images: every fixture template (each sample) renders to exactly the stored 1-bit PNG.
 * After an intended rendering change, regenerate with `UPDATE_GOLDEN=1 pnpm test test/golden` and look at the diff.
 * On a mismatch the actual image and a diff (red = missing ink, blue = extra ink) go to test/out/golden/.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { describe, expect, it } from 'vitest';
import { createBitmap1, getDot, setDot, type Bitmap1 } from '../../src/bitmap.ts';
import { fileAssetResolver, loadLibrary, nodeCanvasFactory, nodeFontResolver } from '../../src/node/index.ts';
import { render } from '../../src/render/render.ts';
import { parseTemplate } from '../../src/schema/validate.ts';

const LIB = new URL('./library/', import.meta.url);
const EXPECTED = new URL('./expected/', import.meta.url);
const OUT = new URL('../out/golden/', import.meta.url);
const UPDATE = process.env.UPDATE_GOLDEN === '1';
const NOW = new Date(2026, 11, 5, 10, 30);

const library = loadLibrary(fileURLToPath(LIB));
const factory = nodeCanvasFactory();

async function readPng(url: URL): Promise<Bitmap1> {
  const img = await loadImage(readFileSync(url));
  const c = createCanvas(img.width, img.height);
  const g = c.getContext('2d');
  g.drawImage(img, 0, 0);
  const px = g.getImageData(0, 0, img.width, img.height).data;
  const bm = createBitmap1(img.width, img.height);
  for (let i = 0; i < img.width * img.height; i++) if (px[i * 4]! < 128) setDot(bm, i % img.width, Math.floor(i / img.width), true);
  return bm;
}

function writePng(url: URL, bm: Bitmap1, other?: Bitmap1): void {
  const c = createCanvas(bm.width, bm.height);
  const g = c.getContext('2d');
  const img = g.createImageData(bm.width, bm.height);
  for (let y = 0; y < bm.height; y++) {
    for (let x = 0; x < bm.width; x++) {
      const a = getDot(bm, x, y);
      const b = other ? getDot(other, x, y) : a;
      const [r, gr, bl] = a === b ? (a ? [0, 0, 0] : [255, 255, 255]) : a ? [40, 90, 255] : [255, 40, 40];
      const i = (y * bm.width + x) * 4;
      img.data[i] = r; img.data[i + 1] = gr; img.data[i + 2] = bl; img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  writeFileSync(url, c.toBuffer('image/png'));
}

function diffCount(a: Bitmap1, b: Bitmap1): number {
  if (a.width !== b.width || a.height !== b.height) return Infinity;
  let n = 0;
  for (let y = 0; y < a.height; y++) for (let x = 0; x < a.width; x++) if (getDot(a, x, y) !== getDot(b, x, y)) n++;
  return n;
}

const files = readdirSync(new URL('./templates/', LIB)).filter((f) => f.endsWith('.json')).sort();

describe('golden fixtures library', () => {
  it('loads without problems', () => {
    expect(library.problems).toEqual([]);
    expect([...library.layouts.keys()]).toEqual(['split']);
    expect([...library.components.keys()]).toEqual(['tag']);
  });
});

describe('golden images', () => {
  for (const file of files) {
    const parsed = parseTemplate(JSON.parse(readFileSync(new URL(`./templates/${file}`, LIB), 'utf8')), library);
    const samples = parsed.ok && parsed.value.samples?.length ? parsed.value.samples : [{ name: 'default', values: {} }];
    for (const sample of samples) {
      const name = `${file.replace(/\.json$/, '')}--${sample.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
      it(name, async () => {
        expect(parsed.issues.filter((i) => i.severity === 'error')).toEqual([]);
        if (!parsed.ok) return;
        const { bitmap, layout } = await render(parsed.value, sample.values, {
          canvasFactory: factory, fonts: nodeFontResolver, assets: fileAssetResolver(library.root),
          getLayout: library.getLayout, getComponent: library.getComponent, mode: 'print', resolve: { now: NOW },
        });
        expect(layout.issues).toEqual([]);
        const expectedUrl = new URL(`${name}.png`, EXPECTED);
        if (UPDATE || !existsSync(expectedUrl)) {
          mkdirSync(EXPECTED, { recursive: true });
          writePng(expectedUrl, bitmap);
          if (!UPDATE) throw new Error(`no golden image yet; wrote ${name}.png, review it and rerun`);
          return;
        }
        const expected = await readPng(expectedUrl);
        const diff = diffCount(bitmap, expected);
        if (diff !== 0) {
          mkdirSync(OUT, { recursive: true });
          writePng(new URL(`${name}.actual.png`, OUT), bitmap);
          if (diff !== Infinity) writePng(new URL(`${name}.diff.png`, OUT), bitmap, expected);
        }
        expect(diff, `${name}: dots differing from the golden image (see test/out/golden/)`).toBe(0);
      });
    }
  }
});
