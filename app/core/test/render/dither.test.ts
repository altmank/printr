import { describe, expect, it } from 'vitest';
import { getDot } from '../../src/bitmap.ts';
import { toBitmap1, toLuma } from '../../src/render/dither.ts';

const gray = (w: number, h: number, v: number, a = 255) => {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) d.set([v, v, v, a], i * 4);
  return d;
};
const blackRatio = (w: number, h: number, v: number, dither: 'ordered' | 'floyd-steinberg' | 'atkinson') => {
  const bm = toBitmap1(gray(w, h, v), w, h, { dither });
  let n = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) n += getDot(bm, x, y) ? 1 : 0;
  return n / (w * h);
};

describe('dither', () => {
  it('threshold matches the Python driver (luma < 128 is black)', () => {
    const bm = toBitmap1(Uint8ClampedArray.of(127, 127, 127, 255, 128, 128, 128, 255), 2, 1);
    expect([getDot(bm, 0, 0), getDot(bm, 1, 0)]).toEqual([1, 0]);
  });
  it('transparent is white', () => {
    expect(toLuma(gray(1, 1, 0, 0), 1, 1)[0]).toBe(255);
  });
  it('invert flips', () => {
    expect(getDot(toBitmap1(gray(1, 1, 255), 1, 1, { invert: true }), 0, 0)).toBe(1);
  });
  for (const mode of ['ordered', 'floyd-steinberg', 'atkinson'] as const) {
    it(`${mode} keeps mid-gray near 50% coverage`, () => {
      expect(blackRatio(32, 32, 128, mode)).toBeGreaterThan(0.4);
      expect(blackRatio(32, 32, 128, mode)).toBeLessThan(0.6);
      expect(blackRatio(16, 16, 0, mode)).toBe(1);
      expect(blackRatio(16, 16, 255, mode)).toBe(0);
    });
  }
});
