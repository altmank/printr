import { describe, expect, it } from 'vitest';
import {
  applyAspect, bakeSize, clampRect, downscaleSize, fitToBox, initialCrop, MIN_CROP, moveCrop, nudgeStep, presetAspect,
  resizeCrop, rotatedSize, rotateRect, rotateTurns, roundRect, type Rect,
} from './crop';

const img = { w: 1000, h: 500 };
const near = (r: Rect, e: Rect) => {
  expect(r.x).toBeCloseTo(e.x, 6);
  expect(r.y).toBeCloseTo(e.y, 6);
  expect(r.w).toBeCloseTo(e.w, 6);
  expect(r.h).toBeCloseTo(e.h, 6);
};

describe('downscaleSize', () => {
  it('caps the longest side and keeps aspect', () => {
    expect(downscaleSize(4032, 3024)).toEqual({ w: 2048, h: 1536 });
    expect(downscaleSize(3024, 4032)).toEqual({ w: 1536, h: 2048 });
  });
  it('never upscales and never returns zero', () => {
    expect(downscaleSize(300, 200)).toEqual({ w: 300, h: 200 });
    expect(downscaleSize(100000, 1, 2048)).toEqual({ w: 2048, h: 1 });
  });
});

describe('rotation', () => {
  it('wraps quarter turns both ways', () => {
    expect(rotateTurns(0, -1)).toBe(3);
    expect(rotateTurns(3, 1)).toBe(0);
    expect(rotateTurns(1, 1)).toBe(2);
  });
  it('swaps size on odd turns', () => {
    expect(rotatedSize(10, 20, 1)).toEqual({ w: 20, h: 10 });
    expect(rotatedSize(10, 20, 2)).toEqual({ w: 10, h: 20 });
  });
  it('maps a crop to the same region after rotating', () => {
    const r = { x: 100, y: 50, w: 200, h: 100 };
    // clockwise: the top-left region moves to the top-right
    expect(rotateRect(r, img.w, img.h, 1)).toEqual({ x: 350, y: 100, w: 100, h: 200 });
    expect(rotateRect(r, img.w, img.h, -1)).toEqual({ x: 50, y: 700, w: 100, h: 200 });
  });
  it('round-trips cw then ccw', () => {
    const r = { x: 12, y: 34, w: 56, h: 78 };
    const cw = rotateRect(r, img.w, img.h, 1);
    expect(rotateRect(cw, img.h, img.w, -1)).toEqual(r);
  });
});

describe('aspect presets', () => {
  const target = { w: 384, h: 240 };
  it('locks to the target, square, original or nothing', () => {
    expect(presetAspect('fit', target, img)).toBeCloseTo(1.6);
    expect(presetAspect('square', target, img)).toBe(1);
    expect(presetAspect('original', target, img)).toBe(2);
    expect(presetAspect('free', target, img)).toBeNull();
  });
  it('initial crop is the largest centred box', () => {
    near(initialCrop(img, 1.6), { x: 100, y: 0, w: 800, h: 500 });
    near(initialCrop(img, 4), { x: 0, y: 125, w: 1000, h: 250 });
    near(initialCrop(img, null), { x: 0, y: 0, w: 1000, h: 500 });
  });
  it('applyAspect keeps the centre and stays inside', () => {
    const r = applyAspect({ x: 400, y: 150, w: 200, h: 200 }, 2, img);
    expect(r.w / r.h).toBeCloseTo(2);
    expect(r.x + r.w / 2).toBeCloseTo(500);
    expect(r.y + r.h / 2).toBeCloseTo(250);
    const big = applyAspect({ x: 0, y: 0, w: 1000, h: 500 }, 0.25, img);
    expect(big.h).toBeCloseTo(500);
    expect(big.w).toBeCloseTo(125);
  });
});

describe('move and clamp', () => {
  it('stops at the edges', () => {
    expect(moveCrop({ x: 900, y: 0, w: 100, h: 100 }, 50, -20, img)).toEqual({ x: 900, y: 0, w: 100, h: 100 });
    expect(moveCrop({ x: 100, y: 100, w: 100, h: 100 }, -30, 40, img)).toEqual({ x: 70, y: 140, w: 100, h: 100 });
  });
  it('clampRect shrinks oversize and slides in', () => {
    expect(clampRect({ x: -10, y: 400, w: 2000, h: 200 }, img)).toEqual({ x: 0, y: 300, w: 1000, h: 200 });
  });
});

describe('resizeCrop', () => {
  const r = { x: 100, y: 100, w: 200, h: 100 };
  it('free: the opposite corner stays fixed', () => {
    expect(resizeCrop(r, 'se', 500, 300, null, img)).toEqual({ x: 100, y: 100, w: 400, h: 200 });
    expect(resizeCrop(r, 'nw', 50, 20, null, img)).toEqual({ x: 50, y: 20, w: 250, h: 180 });
  });
  it('free: clamps to the image and the minimum size', () => {
    expect(resizeCrop(r, 'se', 5000, 5000, null, img)).toEqual({ x: 100, y: 100, w: 900, h: 400 });
    const tiny = resizeCrop(r, 'se', 0, 0, null, img);
    expect(tiny.w).toBe(MIN_CROP);
    expect(tiny.h).toBe(MIN_CROP);
  });
  it('locked: keeps the aspect, follows the stronger axis', () => {
    const a = resizeCrop(r, 'se', 700, 150, 2, img);
    expect(a.w / a.h).toBeCloseTo(2);
    expect(a.w).toBeCloseTo(600);
    expect(a.x).toBe(100);
    expect(a.y).toBe(100);
  });
  it('locked: stops at the edge without breaking the aspect', () => {
    const a = resizeCrop(r, 'se', 2000, 2000, 2, img);
    expect(a.w / a.h).toBeCloseTo(2);
    expect(a.y + a.h).toBeLessThanOrEqual(500 + 1e-9);
    expect(a.x + a.w).toBeLessThanOrEqual(1000 + 1e-9);
    const b = resizeCrop(r, 'nw', -500, -500, 2, img);
    expect(b.w / b.h).toBeCloseTo(2);
    expect(b.x).toBeGreaterThanOrEqual(-1e-9);
    expect(b.y).toBeGreaterThanOrEqual(-1e-9);
    expect(b.x + b.w).toBeCloseTo(300);
    expect(b.y + b.h).toBeCloseTo(200);
  });
});

describe('fit and bake', () => {
  it('fits a crop into the target box in dots', () => {
    expect(fitToBox({ w: 800, h: 500 }, { w: 384, h: 240 })).toEqual({ w: 384, h: 240 });
    expect(fitToBox({ w: 500, h: 500 }, { w: 384, h: 240 })).toEqual({ w: 240, h: 240 });
    expect(fitToBox({ w: 1000, h: 100 }, { w: 384, h: 640 })).toEqual({ w: 384, h: 38 });
  });
  it('bakes at 2× the box, never above the crop size', () => {
    expect(bakeSize({ w: 2000, h: 1250 }, { w: 384, h: 240 })).toEqual({ w: 768, h: 480 });
    expect(bakeSize({ w: 300, h: 200 }, { w: 384, h: 240 })).toEqual({ w: 300, h: 200 });
  });
  it('rounds crops to whole pixels', () => {
    expect(roundRect({ x: 0.4, y: 1.6, w: 10.2, h: 0.1 })).toEqual({ x: 0, y: 2, w: 11, h: 1 });
  });
  it('nudges by about half a percent', () => {
    expect(nudgeStep({ w: 2000, h: 1000 }, false)).toBe(10);
    expect(nudgeStep({ w: 2000, h: 1000 }, true)).toBe(100);
    expect(nudgeStep({ w: 50, h: 50 }, false)).toBe(1);
  });
});
