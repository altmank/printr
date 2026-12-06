import { describe, expect, it } from 'vitest';
import { createBitmap1, getDot, setDot } from '../../src/bitmap.ts';
import { MEDIA_SIZES, resolveMedia } from '../../src/schema/media.ts';
import { headLeft, toHeadBitmap } from '../../src/render/head.ts';

describe('media', () => {
  it('40x60 is 320×480, centred at dot 32', () => {
    const m = MEDIA_SIZES['40x60']!;
    expect([m.width, m.height, m.headDots, m.rows]).toEqual([320, 480, 320, 480]);
    expect(headLeft(m)).toBe(32);
  });
  it('explicit mm, orientation and app sizes', () => {
    expect(resolveMedia({ widthMm: 40, lengthMm: 60, orientation: 'landscape' })).toMatchObject({ width: 480, height: 320, headDots: 320 });
    expect(resolveMedia({ size: '30x50', orientation: 'landscape' })).toMatchObject({ width: 240, height: 384 });
    expect(resolveMedia('nope')).toBeUndefined();
    const app = { roll: resolveMedia({ widthMm: 25, lengthMm: 40 })! };
    expect(resolveMedia('roll', app)).toMatchObject({ width: 200, height: 320 });
    expect(resolveMedia({ widthMm: 60, lengthMm: 40 })!.headDots).toBe(384);
  });
});

describe('toHeadBitmap', () => {
  const m = MEDIA_SIZES['40x60']!;
  it('centres a narrow label and applies offsets', () => {
    const bm = createBitmap1(320, 480);
    setDot(bm, 0, 0, true);
    setDot(bm, 319, 479, true);
    const h = toHeadBitmap(bm, m);
    expect([h.width, h.height]).toEqual([384, 480]);
    expect(getDot(h, 32, 0)).toBe(1);
    expect(getDot(h, 351, 479)).toBe(1);
    const o = toHeadBitmap(bm, m, { offset: { x: -40, y: 3 } });
    expect(o.height).toBe(483);
    expect(getDot(o, 311, 482)).toBe(1); // 351 − 40, row 479 + 3
    expect(getDot(o, 0, 3)).toBe(0); // x = −8 clipped
  });
  it('turns landscape designs clockwise', () => {
    const l = resolveMedia({ size: '40x60', orientation: 'landscape' })!;
    const bm = createBitmap1(l.width, l.height); // 480 × 320
    setDot(bm, 0, 0, true); // design top-left
    const h = toHeadBitmap(bm, l);
    expect([h.width, h.height]).toEqual([384, 480]);
    expect(getDot(h, 32 + 319, 0)).toBe(1); // top edge → high dots, first row
  });
});
