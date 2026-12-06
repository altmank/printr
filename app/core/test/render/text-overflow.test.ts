/**
 * Over-long and odd text in every fit mode: rendering never throws, never draws outside the box when it clips,
 * and reports size, ink bounds and overflow (RenderResult.text) so an editor can draw real ink boxes.
 */
import { describe, expect, it } from 'vitest';
import { nodeCanvasFactory, nodeFontResolver } from '../../src/node/index.ts';
import { render } from '../../src/render/render.ts';
import type { TextReport } from '../../src/render/text.ts';
import type { Template } from '../../src/schema/template.ts';

const factory = nodeCanvasFactory();
const BOX = { x: 20, y: 20, w: 200, h: 80 };

async function draw(text: string, props: Record<string, unknown> = {}): Promise<{ report: TextReport; ink: number }> {
  const t = {
    schema: 'p1l-template/1', id: 'o', name: 'o', media: { size: '30x50' },
    elements: [{ id: 't', type: 'text', ...BOX, size: 32, text, ...props }],
  } as unknown as Template;
  const r = await render(t, {}, { canvasFactory: factory, fonts: nodeFontResolver, mode: 'print' });
  let ink = 0;
  for (const b of r.bitmap.data) for (let v = b; v; v &= v - 1) ink++;
  return { report: r.text.get('t')!, ink };
}

const LONG = 'The quick brown fox jumps over the lazy dog. '.repeat(40);
const TEXTS: Record<string, string> = {
  long: LONG,
  lines: Array.from({ length: 60 }, (_, i) => `line ${i}`).join('\n'),
  word: 'Donaudampfschifffahrtsgesellschaftskapitänsmütze'.repeat(3),
  emoji: 'Hi 😀👍🏽 中文 ✓ ★ ￿ x',
  controls: 'a\u0000b\u0007c\td\u001b',
  spaces: '   ',
  newlines: '\n\n\n',
};
const MODES: Record<string, Record<string, unknown>> = {
  none: {}, wrap: { wrap: true }, shrink: { fit: 'shrink', wrap: true }, fill: { fit: 'fill', wrap: true },
  grow: { fit: 'grow' }, ellipsis: { wrap: true, ellipsis: true, maxLines: 2 },
};

describe('text overflow: every fit mode × awkward text', () => {
  for (const [tn, text] of Object.entries(TEXTS)) {
    for (const [mn, props] of Object.entries(MODES)) {
      it(`${tn} / ${mn}`, async () => {
        const { report } = await draw(text, props);
        expect(report.size).toBeGreaterThan(0);
        expect(Number.isFinite(report.size)).toBe(true);
        if (report.ink) {
          for (const v of Object.values(report.ink)) expect(Number.isFinite(v)).toBe(true);
          if (report.clipped) {
            // Clipped ink stays within the box (cap-height text may hang descenders below it).
            expect(report.ink.x).toBeGreaterThanOrEqual(BOX.x);
            expect(report.ink.y).toBeGreaterThanOrEqual(BOX.y);
            expect(report.ink.x + report.ink.w).toBeLessThanOrEqual(BOX.x + BOX.w + 0.001);
            expect(report.ink.y + report.ink.h).toBeLessThanOrEqual(BOX.y + BOX.h + report.size * 0.3);
          }
        }
      });
    }
  }
});

describe('text overflow: reports', () => {
  it('text that fits reports no overflow and tight ink inside the box', async () => {
    const { report, ink } = await draw('Hello', { align: 'center' });
    expect(report).toMatchObject({ size: 32, lines: 1, overflow: false, truncated: false, brokenWords: false, clipped: false });
    expect(ink).toBeGreaterThan(0);
    const i = report.ink!;
    expect(i.w).toBeGreaterThan(50);
    expect(i.w).toBeLessThan(120);
    expect(i.x + i.w / 2).toBeCloseTo(BOX.x + BOX.w / 2, -1);
    expect(i.h).toBeGreaterThan(20);
    expect(i.h).toBeLessThan(32);
  });

  it('a long unwrapped line overflows, clips, and keeps its start visible even when centred', async () => {
    const { report } = await draw(LONG, { align: 'center' });
    expect(report).toMatchObject({ overflow: true, clipped: true, lines: 1 });
    expect(report.ink!.x).toBeLessThanOrEqual(BOX.x + 2);
  });

  it('wrapped text that is too tall keeps only whole lines', async () => {
    const { report } = await draw(LONG, { wrap: true });
    expect(report).toMatchObject({ overflow: true, truncated: true, clipped: true, lines: 2 });
    expect(report.ink!.y + report.ink!.h).toBeLessThanOrEqual(BOX.y + BOX.h + 10);
  });

  it('shrink picks the largest size at which a long word fits once split, instead of the minimum', async () => {
    const { report } = await draw('Donaudampfschifffahrtsgesellschaft'.repeat(3), { fit: 'shrink', wrap: true });
    expect(report.brokenWords).toBe(true);
    expect(report.overflow).toBe(false);
    expect(report.size).toBeGreaterThan(10);
  });

  it('shrink prefers a smaller size over splitting a word', async () => {
    const { report } = await draw('Extraordinarily', { fit: 'shrink', wrap: true, size: 60 });
    expect(report).toMatchObject({ brokenWords: false, overflow: false, lines: 1 });
    expect(report.size).toBeLessThan(60);
  });

  it('ellipsis truncates and says so', async () => {
    const { report } = await draw(LONG, { wrap: true, ellipsis: true });
    expect(report).toMatchObject({ overflow: true, truncated: true });
  });

  it('empty, whitespace-only and control-only text draw nothing and report no ink', async () => {
    for (const text of ['', '   ', '\n\n', '\u0000\u0007']) {
      const { report, ink } = await draw(text, { fit: 'fill', wrap: true });
      expect(ink).toBe(0);
      expect(report.ink).toBeNull();
      expect(report.overflow).toBe(false);
    }
  });

  it('control characters are dropped and tabs become spaces', async () => {
    const a = await draw('ab\u0007c d');
    const b = await draw('abc\td');
    const c = await draw('abc d');
    expect(a.report.ink).toEqual(c.report.ink);
    expect(b.report.ink).toEqual(c.report.ink);
  });

  it('a box smaller than its padding draws nothing but reports overflow', async () => {
    const { report, ink } = await draw('Hello', { padding: 200, fit: 'shrink', wrap: true });
    expect(ink).toBe(0);
    expect(report.overflow).toBe(true);
  });

  it('very long text renders quickly in every mode', async () => {
    const text = 'word '.repeat(2000);
    const t0 = performance.now();
    for (const props of Object.values(MODES)) await draw(text, props);
    expect(performance.now() - t0).toBeLessThan(5000);
  });
});
