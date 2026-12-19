/** Quick print logic with computed values `{=…}` (ids used only inside expressions count as used). */
import { layout, type Field, type Template } from '@p1l/core';
import { describe, expect, it } from 'vitest';
import { counterRange, needsPerCopy, overflowWarnings, usedCounters, usedNames } from './logic';

const NOW = new Date(2026, 11, 5, 14, 30);

function tpl(fields: Field[], elements: Template['elements']): Template {
  return { schema: 'p1l-template/1', id: 'test/t', name: 'Test', media: { size: '30x50' }, fields, elements };
}

const dose: Template = tpl(
  [
    { id: 'dose', label: 'Dose', type: 'number', default: 10 },
    { id: 'bac', label: 'Water', type: 'number', default: 2 },
    { id: 'mg1', label: 'Vial', type: 'number', default: 5 },
    { id: 'n', label: 'Vial no.', type: 'counter', start: 1, step: 1 },
  ],
  [
    { id: 'title', type: 'text', text: 'Dose\n{=dose / 100 / bac * mg1 * 1000|fixed:0|suf: mcg}', x: 0, y: 0, w: 384, h: 120 },
    { id: 'serial', type: 'text', text: 'Vial {=n * 10|pad:3}', x: 0, y: 120, w: 384, h: 60 },
  ],
);

describe('quick print with computed values', () => {
  it('counts ids used inside expressions', () => {
    expect([...usedNames(dose)].sort()).toEqual(['bac', 'dose', 'mg1', 'n']);
    expect(usedCounters(dose).map((f) => f.id)).toEqual(['n']);
    expect(needsPerCopy(dose)).toBe(true);
  });

  it('sees {copy} inside an expression as per-copy', () => {
    const t = tpl([], [{ id: 't', type: 'text', text: 'Box {=copy * 2}', x: 0, y: 0, w: 100, h: 30 }]);
    expect(needsPerCopy(t)).toBe(true);
    expect(needsPerCopy(tpl([], [{ id: 't', type: 'text', text: 'Box {=2 * 2}', x: 0, y: 0, w: 100, h: 30 }]))).toBe(false);
  });

  it('ignores ids of an invalid expression (core prints it as written)', () => {
    const t = tpl([{ id: 'n', label: 'N', type: 'counter' }], [{ id: 't', type: 'text', text: '{=n * 2x}', x: 0, y: 0, w: 100, h: 30 }]);
    expect(usedCounters(t)).toEqual([]);
    expect(needsPerCopy(t)).toBe(false);
  });

  it('shows the counter range through the expression', () => {
    expect(counterRange(dose, { dose: 10, bac: 2, mg1: 5, n: 1 }, 'n', 3, NOW)).toBe('Vial 010 → Vial 030');
  });

  it('marks fields used by an overflowing computed text', () => {
    const values = { dose: 10, bac: 2, mg1: 5, n: 1 };
    const lay = layout(dose, values);
    const [w] = overflowWarnings(['title'], lay, dose, values);
    expect(w?.fieldIds).toEqual(['dose', 'bac', 'mg1']);
    expect(w?.message).toBe("“Dose 250 mcg” doesn't fit. Shorten it or the text will be cut.");
  });
});
