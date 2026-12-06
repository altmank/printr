import { describe, expect, it } from 'vitest';
import {
  boxFromPoints, handleCursor, nextRotation, pointerAngle, resizeBox, resizeRotated, rotatePoint, visibleHandles, visualAngle,
} from './handles';
import { roundBox } from '../model/geometry';

const box = { x: 10, y: 20, w: 100, h: 50 };

describe('resizeBox', () => {
  it('moves only the dragged edges', () => {
    expect(resizeBox(box, 'se', 10, 5)).toEqual({ x: 10, y: 20, w: 110, h: 55 });
    expect(resizeBox(box, 'nw', 10, 5)).toEqual({ x: 20, y: 25, w: 90, h: 45 });
    expect(resizeBox(box, 'e', 10, 99)).toEqual({ x: 10, y: 20, w: 110, h: 50 });
    expect(resizeBox(box, 'n', 99, -10)).toEqual({ x: 10, y: 10, w: 100, h: 60 });
  });

  it('clamps to the minimum size instead of flipping', () => {
    expect(resizeBox(box, 'e', -500, 0)).toEqual({ x: 10, y: 20, w: 1, h: 50 });
    expect(resizeBox(box, 'w', 500, 0, { min: 4 })).toEqual({ x: 106, y: 20, w: 4, h: 50 });
  });

  it('keeps the aspect ratio with Shift', () => {
    const r = resizeBox(box, 'se', 100, 0, { keepAspect: true });
    expect(r).toEqual({ x: 10, y: 20, w: 200, h: 100 });
    const nw = resizeBox(box, 'nw', -100, 0, { keepAspect: true });
    expect(nw).toEqual({ x: -90, y: -30, w: 200, h: 100 });
    const e = resizeBox(box, 'e', 100, 0, { keepAspect: true });
    expect(e).toEqual({ x: 10, y: -5, w: 200, h: 100 });
  });
});

describe('resizeRotated', () => {
  it('equals resizeBox at 0°', () => {
    expect(resizeRotated(box, 0, 'se', 10, 5)).toEqual(resizeBox(box, 'se', 10, 5));
  });

  it('keeps the opposite corner fixed on the label', () => {
    const angle = 30;
    const corner = (b: typeof box, u: number, v: number) => {
      const p = rotatePoint((u - 0.5) * b.w, (v - 0.5) * b.h, angle);
      return { x: b.x + b.w / 2 + p.x, y: b.y + b.h / 2 + p.y };
    };
    const r = resizeRotated(box, angle, 'se', 20, 10);
    const a = corner(box, 0, 0);
    const b = corner(r, 0, 0);
    expect(b.x).toBeCloseTo(a.x);
    expect(b.y).toBeCloseTo(a.y);
    expect(r.w).toBeGreaterThan(box.w);
  });
});

describe('rotation', () => {
  it('measures clockwise from straight up', () => {
    expect(pointerAngle(0, 0, 0, -10)).toBeCloseTo(0);
    expect(pointerAngle(0, 0, 10, 0)).toBeCloseTo(90);
    expect(pointerAngle(0, 0, 0, 10)).toBeCloseTo(180);
  });

  it('normalises and snaps', () => {
    expect(nextRotation(0, 0, -30)).toBe(330);
    expect(nextRotation(10, 0, 22, 15)).toBe(30);
    expect(nextRotation(350, 0, 20)).toBe(10);
  });

  it('draws every angle rotated, normalised to [0, 360)', () => {
    expect(visualAngle(90)).toBe(90);
    expect(visualAngle(-180)).toBe(180);
    expect(visualAngle(360)).toBe(0);
    expect(visualAngle(30)).toBe(30);
    expect(visualAngle(-30)).toBe(330);
  });

  it('turns resize cursors with the box', () => {
    expect(handleCursor('n', 0)).toBe('ns-resize');
    expect(handleCursor('e', 0)).toBe('ew-resize');
    expect(handleCursor('ne', 0)).toBe('nesw-resize');
    expect(handleCursor('se', 0)).toBe('nwse-resize');
    expect(handleCursor('n', 90)).toBe('ew-resize');
  });
});

describe('boxes', () => {
  it('builds and rounds boxes', () => {
    expect(boxFromPoints(10, 10, 0, 4)).toEqual({ x: 0, y: 4, w: 10, h: 6 });
    expect(roundBox({ x: 0.4, y: 0.6, w: 10.2, h: 0.1 })).toEqual({ x: 0, y: 1, w: 11, h: 1 });
  });
});

describe('visibleHandles', () => {
  it('shows all 8 on a roomy box', () => {
    expect(visibleHandles(200, 120, 44)).toHaveLength(8);
  });
  it('drops edge handles on short sides', () => {
    expect(visibleHandles(200, 40, 44)).toEqual(['nw', 'n', 'ne', 'se', 's', 'sw']);
    expect(visibleHandles(60, 120, 44)).toEqual(['nw', 'ne', 'e', 'se', 'sw', 'w']);
  });
  it('keeps one corner on a box smaller than a touch target', () => {
    expect(visibleHandles(30, 20, 44)).toEqual(['se']);
  });
});
