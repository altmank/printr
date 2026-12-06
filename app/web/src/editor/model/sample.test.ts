import { describe, expect, it } from 'vitest';
import { parseTemplate, render } from '@p1l/core';
import { nodeCanvasFactory, nodeFontResolver } from '@p1l/core/node/index.ts';
import { sampleDoc } from './sample';

describe('sampleDoc', () => {
  it('is a valid schema v1 template', () => {
    const r = parseTemplate(sampleDoc());
    expect(r.issues.filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('flags only its header band as a stick risk', async () => {
    const r = await render(sampleDoc(), {}, { canvasFactory: nodeCanvasFactory(), fonts: nodeFontResolver, mode: 'print' });
    expect(r.stickRisk.bands.length).toBeGreaterThan(0);
    for (const b of r.stickRisk.bands) {
      expect(b.y0).toBeGreaterThanOrEqual(8);
      expect(b.y1).toBeLessThanOrEqual(72);
    }
  });
});
