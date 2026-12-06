import { describe, expect, it } from 'vitest';
import {
  NO_INSETS, centerView, fitView, fitZoom, rulerStep, snapZoom, stepZoom, toLabel, toScreen, wheelFactor, zoomAbout,
} from './viewMath';

const label = { w: 384, h: 240 };

describe('fit', () => {
  it('fits the label with padding and centres it', () => {
    const v = fitView(label, { w: 1000, h: 700 }, NO_INSETS);
    expect(v.zoom).toBeCloseTo(936 / 384); // whole factor 2 would lose 18 %, so no rounding
    expect(v.panX).toBeCloseTo((1000 - 384 * v.zoom) / 2);
    expect(v.panY).toBeCloseTo((700 - 240 * v.zoom) / 2);
  });

  it('rounds down to a whole factor only when that costs at most 15 %', () => {
    expect(fitZoom(label, { w: 384 * 3.2 + 64, h: 2000 }, NO_INSETS)).toBe(3);
    expect(fitZoom(label, { w: 384 * 2.9 + 64, h: 2000 }, NO_INSETS)).toBeCloseTo(2.9);
    expect(fitZoom(label, { w: 384 * 1.5 + 64, h: 2000 }, NO_INSETS)).toBeCloseTo(1.5);
  });

  it('keeps clear of insets', () => {
    const ins = { top: 50, right: 300, bottom: 0, left: 0 };
    const v = fitView(label, { w: 1000, h: 700 }, ins);
    expect(v.panX + label.w * v.zoom).toBeLessThanOrEqual(700);
    expect(v.panY).toBeGreaterThanOrEqual(50);
  });

  it('centres a fixed zoom', () => {
    expect(centerView(label, { w: 800, h: 600 }, NO_INSETS, 1)).toEqual({ zoom: 1, panX: 208, panY: 180 });
  });
});

describe('zoom', () => {
  it('steps through discrete zooms', () => {
    expect(stepZoom(1, 1)).toBe(1.25);
    expect(stepZoom(1, -1)).toBe(0.75);
    expect(stepZoom(2.2, 1)).toBe(2.5);
    expect(stepZoom(2.2, -1)).toBe(2);
    expect(stepZoom(32, 1)).toBe(32);
    expect(stepZoom(0.25, -1)).toBe(0.25);
  });

  it('snaps near whole device-pixel factors', () => {
    expect(snapZoom(2.95)).toBe(3);
    expect(snapZoom(2.5)).toBe(2.5);
    expect(snapZoom(1.48, 2)).toBe(1.5);
    expect(snapZoom(100)).toBe(32);
  });

  it('keeps the point under the cursor fixed', () => {
    const v = { zoom: 2, panX: 100, panY: 50 };
    const before = toLabel(v, 300, 200);
    const z = zoomAbout(v, 4, 300, 200);
    const after = toScreen(z, before.x, before.y);
    expect(after.x).toBeCloseTo(300);
    expect(after.y).toBeCloseTo(200);
  });

  it('maps wheel deltas to gentle factors', () => {
    expect(wheelFactor(0)).toBe(1);
    expect(wheelFactor(-100)).toBeGreaterThan(1);
    expect(wheelFactor(100)).toBeLessThan(1);
    expect(wheelFactor(1000)).toBe(wheelFactor(100));
  });
});

describe('rulers', () => {
  it('picks a nice mm step', () => {
    expect(rulerStep(8 * 8)).toBe(1);
    expect(rulerStep(8 * 2)).toBe(5);
    expect(rulerStep(8)).toBe(10);
  });
});
