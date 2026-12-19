import { describe, expect, it } from 'vitest';
import { segments } from './textStyle';

describe('segments with computed values', () => {
  it('shows {=…} as a chip that carries its expression', () => {
    expect(segments('Give {=dose / 100 * mg1|fixed:0} mcg ({unit})')).toEqual([
      { text: 'Give ', field: false },
      { text: '{=dose / 100 * mg1|fixed:0}', field: true, expr: 'dose / 100 * mg1' },
      { text: ' mcg (', field: false },
      { text: '{unit}', field: true },
      { text: ')', field: false },
    ]);
  });

  it('keeps every character, so the mirror lines up with the textarea', () => {
    for (const s of ['{{=a}} {= a * b } {x|add:{m}d}', 'a {=b', '{=}{a}']) {
      expect(segments(s).map((seg) => seg.text).join('')).toBe(s);
    }
    expect(segments('{{=a}}')).toEqual([{ text: '{{=a}}', field: false }]);
    expect(segments('{= a * b }')[0]).toEqual({ text: '{= a * b }', field: true, expr: 'a * b' });
  });
});
