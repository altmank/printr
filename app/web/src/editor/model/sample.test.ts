import { describe, expect, it } from 'vitest';
import { parseTemplate, render } from '@p1l/core';
import { nodeCanvasFactory, nodeFontResolver } from '@p1l/core/node/index.ts';
import { sampleDoc } from './sample';

describe('sampleDoc', () => {
  it('is a valid schema v1 template', () => {
    const r = parseTemplate(sampleDoc());
    expect(r.issues.filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('keeps side margins, so it never trips the "may stick" hint', async () => {
    const r = await render(sampleDoc(), {}, { canvasFactory: nodeCanvasFactory(), fonts: nodeFontResolver, mode: 'print' });
    expect(r.stickRisk.bands).toEqual([]);
  });
});
