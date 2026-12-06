/** "May stick" hint: the bands the designer shows come straight from core's render result (`stickRisk.bands`). */
import { render, type Template } from '@p1l/core';
import { nodeCanvasFactory, nodeFontResolver } from '@p1l/core/node/index.ts';
import { describe, expect, it } from 'vitest';

const band = (x: number, w: number): Template =>
  ({ version: 1, name: 's', media: { size: '30x50' }, elements: [{ id: 'band', type: 'rect', x, y: 0, w, h: 60, fill: 'black' }] }) as unknown as Template;

const bandsOf = async (t: Template) =>
  (await render(t, {}, { canvasFactory: nodeCanvasFactory(), fonts: nodeFontResolver, mode: 'preview', smooth: true, scale: 2 })).stickRisk.bands;

describe('stick risk', () => {
  it('flags an edge-to-edge black band in its own label rows, also in smooth mode', async () => {
    const bands = await bandsOf(band(0, 384));
    expect(bands.length).toBeGreaterThan(0);
    expect(bands[0]?.y0).toBe(0);
    expect(bands[0]?.y1).toBeLessThanOrEqual(60);
  });

  it('flags a wide band even when it keeps a side margin (over 55% of the width)', async () => {
    expect((await bandsOf(band(16, 352))).length).toBeGreaterThan(0);
  });

  it('stays quiet for a band narrower than 55% of the width', async () => {
    expect(await bandsOf(band(117, 150))).toEqual([]);
  });
});
