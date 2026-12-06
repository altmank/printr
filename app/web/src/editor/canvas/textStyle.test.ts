import type { TextElement } from '@p1l/core';
import { describe, expect, it } from 'vitest';
import { cssTransform, fittedSize, fontWeight, innerBox, segments } from './textStyle';

const text = (p: Partial<TextElement> = {}): TextElement => ({ id: 't', type: 'text', text: 'HELLO', ...p });
/** Fake measurer: every glyph is 0.5 em wide. */
const measure = (line: string, size: number) => line.length * size * 0.5;

describe('fittedSize', () => {
  it('uses the size as is without fit', () => {
    expect(fittedSize(text({ size: 40 }), undefined, { w: 10, h: 10 }, 'HELLO', measure).size).toBe(40);
    expect(fittedSize(text(), { size: 20 }, { w: 10, h: 10 }, 'HELLO', measure).size).toBe(20);
  });

  it('shrinks to the width but never grows', () => {
    // 5 glyphs × 0.5 em = 2.5 em; 100 dots wide → 40 dots fits.
    expect(fittedSize(text({ size: 60, fit: 'shrink' }), undefined, { w: 100, h: 500 }, 'HELLO', measure).size).toBeCloseTo(40);
    expect(fittedSize(text({ size: 20, fit: 'shrink' }), undefined, { w: 100, h: 500 }, 'HELLO', measure).size).toBe(20);
  });

  it('fills to the height when that is the tighter side and honours min/max', () => {
    const m = fittedSize(text({ size: 10, fit: 'fill' }), undefined, { w: 1000, h: 23 }, 'A\nB', measure);
    expect(m.size).toBeCloseTo(23 / (2 * 1.15));
    expect(m.lines).toBe(2);
    expect(fittedSize(text({ size: 10, fit: 'grow', maxSize: 30 }), undefined, { w: 1000, h: 1000 }, 'HELLO', measure).size).toBe(30);
  });
});

describe('text helpers', () => {
  it('maps weights and transforms', () => {
    expect(fontWeight(text({ weight: 'bold' }), undefined)).toBe(700);
    expect(fontWeight(text(), { weight: 600 })).toBe(600);
    expect(cssTransform('upper')).toBe('uppercase');
    expect(cssTransform(undefined)).toBe('none');
  });

  it('subtracts padding', () => {
    expect(innerBox(text({ padding: [2, 4] }), { w: 100, h: 50 })).toMatchObject({ w: 92, h: 46, t: 2, l: 4 });
  });

  it('splits {field} placeholders into chips', () => {
    expect(segments('Tag {tag} at {location|upper}!')).toEqual([
      { text: 'Tag ', field: false },
      { text: '{tag}', field: true },
      { text: ' at ', field: false },
      { text: '{location|upper}', field: true },
      { text: '!', field: false },
    ]);
    expect(segments('{ not a field }')).toEqual([{ text: '{ not a field }', field: false }]);
  });
});
