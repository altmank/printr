// Thumbnails keep the printed label's aspect: the paper box takes the label's (or the drawn bitmap's) ratio and the
// bitmap is letterboxed, never stretched. Layout itself is checked in the browser (scratch probe); this pins the inputs.
import type { MediaSpec, Template } from '@p1l/core';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LabelThumb } from '@/ui';
import { labelDims } from './media';
import { TemplateThumb } from './TemplateThumb';

/** Expected ratio where it is pinned by the protocol (0: whatever core's media table says). */
const MEDIA: [string, MediaSpec, number][] = [
  ['30x50 wide', { size: '30x50' }, 384 / 240],
  ['30x50 tall', { size: '30x50', orientation: 'landscape' }, 240 / 384],
  ['40x60', { size: '40x60' }, 0],
  ['50x80', { size: '50x80' }, 0],
  ['50x80 rotated', { size: '50x80', orientation: 'landscape' }, 0],
];

/** The paper's `--aspect` as a number. */
function aspectOf(html: string): number {
  const m = /--aspect:\s*([\d.]+)\s*\/\s*([\d.]+)/.exec(html);
  if (!m) throw new Error(`no --aspect in ${html}`);
  return Number(m[1]) / Number(m[2]);
}

const near = (a: number, b: number) => Math.abs(a / b - 1) <= 0.02;

function tpl(media: MediaSpec): Template {
  return { schema: 'p1l-template/1', id: 'test/t', name: 'T', media, elements: [] };
}

describe('thumbnail aspect', () => {
  for (const [name, media, want] of MEDIA) {
    it(`${name}: the paper has the label's aspect`, () => {
      const d = labelDims(media);
      if (want) expect(near(d.width / d.height, want)).toBe(true);
      const html = renderToStaticMarkup(<LabelThumb widthDots={d.width} heightDots={d.height} src={null} alt="x" />);
      expect(near(aspectOf(html), d.width / d.height)).toBe(true);
    });
  }

  it('takes the drawn bitmap aspect over a mismatched size', () => {
    const bitmap = { width: 480, height: 768 } as unknown as ImageBitmap;
    const html = renderToStaticMarkup(<LabelThumb widthDots={384} heightDots={240} src={bitmap} alt="x" />);
    expect(near(aspectOf(html), 480 / 768)).toBe(true);
  });

  it('a template thumbnail on other stock (History) is sized for that stock', () => {
    const tall = tpl({ size: '30x50', orientation: 'landscape' });
    const own = renderToStaticMarkup(<TemplateThumb template={tall} />);
    expect(near(aspectOf(own), 240 / 384)).toBe(true);
    const stock = renderToStaticMarkup(<TemplateThumb template={tall} media={{ size: '50x80' }} />);
    const big = labelDims({ size: '50x80' });
    expect(near(aspectOf(stock), big.width / big.height)).toBe(true);
    const roll = renderToStaticMarkup(<TemplateThumb template={tall} media={{ widthMm: 40, lengthMm: 30 }} />);
    const d = labelDims({ widthMm: 40, lengthMm: 30 });
    expect(near(aspectOf(roll), d.width / d.height)).toBe(true);
  });
});
