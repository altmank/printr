/**
 * Typing past a text box never breaks the drawing: for hostile strings in every fit mode, core still renders, the
 * text's ink stays inside its box (clipped cleanly), the other elements still print, and text that could not fit is
 * reported as overflow so the canvas and inspector can flag it.
 */
import { getDot, render, type Bitmap1, type Template } from '@p1l/core';
import { nodeCanvasFactory, nodeFontResolver } from '@p1l/core/node/index.ts';
import { describe, expect, it } from 'vitest';

const factory = nodeCanvasFactory();

const STRINGS: Record<string, string> = {
  long: 'The quick brown fox jumps over the lazy dog again and again and again until the box is far too small',
  'many lines': Array.from({ length: 30 }, (_, i) => `Line ${i + 1}`).join('\n'),
  unbreakable: 'Supercalifragilisticexpialidocious-ANTIDISESTABLISHMENTARIANISM-0123456789',
  emoji: '🔥 Hot 🚿 water ⚠️ 😀😀😀😀😀😀😀😀',
  'non-Latin': 'Горячая вода 热水 お湯 ماء ساخن गरम पानी Ζεστό νερό',
};
const FITS = ['none', 'shrink', 'grow', 'fill'] as const;
const BOX = { x: 40, y: 60, w: 160, h: 48 };
/** A rect elsewhere on the label: it must still print whatever the text does. */
const MARK = { x: 300, y: 20, w: 40, h: 40 };

function doc(text: string, fit: (typeof FITS)[number], wrap: boolean): Template {
  return {
    version: 1,
    name: 't',
    media: { size: '30x50' },
    elements: [
      { id: 't', type: 'text', text, ...BOX, size: 32, fit, wrap },
      { id: 'm', type: 'rect', ...MARK, fill: 'black' },
    ],
  } as unknown as Template;
}

function inkOutside(bm: Bitmap1, inside: (x: number, y: number) => boolean): number {
  let n = 0;
  for (let y = 0; y < bm.height; y++) for (let x = 0; x < bm.width; x++) if (getDot(bm, x, y) && !inside(x, y)) n++;
  return n;
}

const within = (b: { x: number; y: number; w: number; h: number }, x: number, y: number) =>
  x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h;

describe('text past its box', () => {
  for (const [name, text] of Object.entries(STRINGS)) {
    for (const fit of FITS) {
      for (const wrap of [true, false]) {
        it(`${name}, fit ${fit}, ${wrap ? 'wrapped' : 'one line'}`, async () => {
          const r = await render(doc(text, fit, wrap), {}, { canvasFactory: factory, fonts: nodeFontResolver, mode: 'print' });
          expect(inkOutside(r.bitmap, (x, y) => within(BOX, x, y) || within(MARK, x, y)), 'ink outside the text box').toBe(0);
          expect(getDot(r.bitmap, MARK.x + 20, MARK.y + 20), 'other elements still print').toBeTruthy();
          const rep = r.text.get('t');
          expect(rep).toBeDefined();
          if (rep?.clipped || rep?.truncated) expect(rep.overflow, 'cut text is reported as overflow').toBe(true);
        });
      }
    }
  }
});
