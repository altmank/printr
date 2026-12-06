/**
 * Group boxes come from the layout core really drew: a stack group placed by a library layout preset (zones) with
 * auto-height text must enclose its children where they print, inside the label.
 */
import { render, type Box } from '@p1l/core';
import { nodeCanvasFactory, nodeFontResolver } from '@p1l/core/node/index.ts';
import { describe, expect, it } from 'vitest';
import { getBundledTemplate, libraryLookups } from '@/library/catalog';
import { boxOf, labelSize, setDrawnLayout } from '../model/geometry';

const inside = (inner: Box, outer: Box, slop = 0.5) =>
  inner.x >= outer.x - slop && inner.y >= outer.y - slop && inner.x + inner.w <= outer.x + outer.w + slop && inner.y + inner.h <= outer.y + outer.h + slop;

describe('stack group box', () => {
  const doc = getBundledTemplate('workshop/drawer-hardware')!;

  it('uses the layout preset zones before the first render', () => {
    const b = boxOf(doc, 'stack')!;
    const { w } = labelSize(doc);
    expect(b.x).toBeGreaterThanOrEqual(88);
    expect(b.x + b.w).toBeLessThanOrEqual(w);
  });

  it('encloses its children as drawn, inside the label', async () => {
    const r = await render(doc, {}, { ...libraryLookups, canvasFactory: nodeCanvasFactory(), fonts: nodeFontResolver, mode: 'print' });
    setDrawnLayout(doc, r.layout);
    const g = boxOf(doc, 'stack')!;
    const { w, h } = labelSize(doc);
    expect(inside(g, { x: 0, y: 0, w, h })).toBe(true);
    for (const id of ['size', 'kind', 'material']) {
      const drawn = r.layout.elements.find((e) => e.id === id)!;
      expect(boxOf(doc, id)).toEqual(drawn.box);
      expect(inside(drawn.box, g)).toBe(true);
    }
  });
});
