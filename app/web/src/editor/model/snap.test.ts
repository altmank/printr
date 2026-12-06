import { describe, expect, it } from 'vitest';
import type { Template } from '@p1l/core';
import { snapMove, snapPoint, snapResize, type SnapOptions } from './snap';

/** 384×240, safe box 12..372 × 12..228; A and C are 40×40 at y 100. */
const doc = (extra: Partial<Template> = {}): Template => ({
  schema: 'p1l-template/1',
  id: 'my/snap',
  name: 'Snap',
  media: { size: '30x50', margin: 12 },
  elements: [
    { id: 'A', type: 'rect', x: 50, y: 100, w: 40, h: 40 },
    { id: 'C', type: 'rect', x: 200, y: 100, w: 40, h: 40 },
    { id: 'H', type: 'rect', x: 150, y: 150, w: 4, h: 4, hidden: true },
  ],
  ...extra,
});
const opts = (o: Partial<SnapOptions> = {}): SnapOptions => ({ threshold: 4, exclude: [], ...o });
const M = (x: number, y: number) => ({ x, y, w: 40, h: 40 });

describe('snapMove', () => {
  it('snaps to the label edge within the threshold, with a full-height guide', () => {
    const r = snapMove(doc(), M(3, 30), opts());
    expect([r.dx, r.dy]).toEqual([-3, 0]);
    expect(r.guides).toContainEqual({ axis: 'x', pos: 0, from: 0, to: 240 });
  });

  it('ignores targets beyond the threshold', () => {
    expect(snapMove(doc(), M(20, 30), opts())).toEqual({ dx: 0, dy: 0, guides: [] });
    expect(snapMove(doc(), M(20, 30), opts({ threshold: 8 })).dx).toBe(-8); // left edge → safe box 12
  });

  it('snaps the centre to the label centre and edges to the safe box', () => {
    expect(snapMove(doc(), M(170, 30), opts()).dx).toBe(2);
    const r = snapMove(doc(), M(330, 185), opts());
    expect([r.dx, r.dy]).toEqual([2, 3]); // right edge → 372, bottom edge → 228
  });

  it('snaps to other elements but not to the moving ones or hidden ones', () => {
    expect(snapMove(doc(), M(52, 30), opts()).dx).toBe(-2);
    expect(snapMove(doc(), M(52, 30), opts({ exclude: ['A'] })).dx).toBe(0);
    expect(snapMove(doc(), { x: 156, y: 30, w: 10, h: 10 }, opts()).dx).toBe(0); // hidden H's right edge is 154
  });

  it('picks the nearest target per axis', () => {
    // left edge 197 → C.x 200 (+3); right edge 237 → C.right 240 (+3); centre 217 → C centre 220 (+3); label centre 192 out of range
    const r = snapMove(doc(), M(198, 98), opts());
    expect([r.dx, r.dy]).toEqual([2, 2]);
    expect(r.guides.filter((g) => g.axis === 'x').map((g) => g.pos)).toEqual([200, 220, 240]);
  });

  it('snaps to zone edges and centres', () => {
    const d = doc({ zones: [{ id: 'z', x: 300, y: 20, w: 60, h: 60 }] });
    expect(snapMove(d, M(298, 150), opts()).dx).toBe(2);
    expect(snapMove(d, M(298, 150), opts({ exclude: ['zone:z'] })).dx).toBe(0);
  });

  it('equal gaps between two neighbours, with mm distance guides', () => {
    const r = snapMove(doc(), M(127, 100), opts());
    expect(r.dx).toBe(-2);
    const gaps = r.guides.filter((g) => g.label !== undefined);
    expect(gaps).toEqual([
      { axis: 'y', pos: 120, from: 90, to: 125, label: '4.4' },
      { axis: 'y', pos: 120, from: 165, to: 200, label: '4.4' },
    ]);
  });

  it('grid: snaps without guides; objects win ties', () => {
    expect(snapMove(doc(), M(132, 30), opts({ grid: 10 }))).toEqual({ dx: -2, dy: 0, guides: [] });
    const r = snapMove(doc(), M(53, 30), opts({ grid: 10 }));
    expect(r.dx).toBe(-3);
    expect(r.guides.some((g) => g.axis === 'x' && g.pos === 50)).toBe(true);
  });
});

describe('snapResize', () => {
  it('moves only the dragged edges', () => {
    const r = snapResize(doc(), { x: 100, y: 30, w: 98, h: 40 }, 'e', opts());
    expect(r.box).toEqual({ x: 100, y: 30, w: 100, h: 40 });
    expect(r.guides).toEqual([{ axis: 'x', pos: 200, from: 30, to: 140 }]);
    const nw = snapResize(doc(), { x: 10, y: 3, w: 60, h: 40 }, 'nw', opts());
    expect(nw.box).toEqual({ x: 12, y: 0, w: 58, h: 43 });
    const s = snapResize(doc(), { x: 300, y: 50, w: 20, h: 48 }, 's', opts());
    expect(s.box).toEqual({ x: 300, y: 50, w: 20, h: 50 });
  });

  it('respects the threshold and the grid', () => {
    expect(snapResize(doc(), { x: 100, y: 30, w: 80, h: 40 }, 'e', opts()).box.w).toBe(80);
    expect(snapResize(doc(), { x: 100, y: 30, w: 88, h: 40 }, 'e', opts({ grid: 5 })).box).toEqual({ x: 100, y: 30, w: 90, h: 40 });
  });
});

describe('snapPoint', () => {
  it('a smart target wins over the grid, with its guide; whole dots even for a fractional target', () => {
    // A's right edge is x 90; an odd-sized box centres on a half dot (x 101.5).
    const d = doc({ elements: [{ id: 'A', type: 'rect', x: 50, y: 100, w: 40, h: 40 }, { id: 'O', type: 'rect', x: 100, y: 10, w: 3, h: 3 }] });
    const r = snapPoint(d, { x: 89, y: 61.3 }, opts({ grid: 4 }));
    expect([r.x, r.y]).toEqual([90, 60]);
    expect(r.guides).toContainEqual(expect.objectContaining({ axis: 'x', pos: 90 }));
    expect(r.guides.some((g) => g.axis === 'y')).toBe(false);
    const c = snapPoint(d, { x: 101.2, y: 30 }, opts({ grid: 4, threshold: 1 }));
    expect(Number.isInteger(c.x)).toBe(true);
    expect(Math.abs(c.x - 101.5)).toBe(0.5);
  });

  it('falls back to the grid, or to whole dots without one', () => {
    expect(snapPoint(doc(), { x: 25.1, y: 33.7 }, opts({ grid: 4 }))).toMatchObject({ x: 24, y: 32, guides: [] });
    expect(snapPoint(doc(), { x: 25.1, y: 33.7 }, opts())).toMatchObject({ x: 25, y: 34 });
  });
});
