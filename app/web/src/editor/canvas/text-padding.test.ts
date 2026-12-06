/** Text padding (#22): an inverted text with Fit fill keeps its letters clear of the band edges by the padding. */
import { render, type Template } from '@p1l/core';
import { nodeCanvasFactory, nodeFontResolver } from '@p1l/core/node/index.ts';
import { describe, expect, it } from 'vitest';
import { INVERT_PADDING } from '../panels/inspector/TextSection';

const BOX = { x: 20, y: 20, w: 300, h: 80 };

const doc = (padding?: number): Template =>
  ({
    version: 1,
    name: 't',
    media: { size: '30x50' },
    elements: [{ id: 't', type: 'text', text: 'HOT WATER', ...BOX, fit: 'fill', invert: true, ...(padding === undefined ? {} : { padding }) }],
  }) as unknown as Template;

async function inkOf(padding?: number) {
  const r = await render(doc(padding), {}, { canvasFactory: nodeCanvasFactory(), fonts: nodeFontResolver, mode: 'print' });
  const ink = r.text.get('t')?.ink;
  if (!ink) throw new Error('no ink reported');
  return ink;
}

describe('text padding', () => {
  it('insets the fitted letters by the padding on every side', async () => {
    const ink = await inkOf(INVERT_PADDING * 2);
    const pad = INVERT_PADDING * 2;
    expect(ink.y).toBeGreaterThanOrEqual(BOX.y + pad - 1);
    expect(ink.y + ink.h).toBeLessThanOrEqual(BOX.y + BOX.h - pad + 1);
    expect(ink.x).toBeGreaterThanOrEqual(BOX.x + pad - 1);
    expect(ink.x + ink.w).toBeLessThanOrEqual(BOX.x + BOX.w - pad + 1);
  });

  it('the default invert inset pulls the letters off the band edge', async () => {
    const flush = await inkOf();
    const padded = await inkOf(INVERT_PADDING);
    expect(padded.h).toBeLessThan(flush.h);
    expect(padded.y - BOX.y).toBeGreaterThanOrEqual(INVERT_PADDING - 1);
  });
});
