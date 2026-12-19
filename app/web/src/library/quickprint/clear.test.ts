import type { Field } from '@p1l/core';
import { describe, expect, it } from 'vitest';
import { clearedValues, defaultValues, emptyRequired, initialValues, invalidReason, sameValues } from './logic';

const NOW = new Date(2026, 11, 6, 10, 0);

const fields: Field[] = [
  { id: 'name', label: 'Name', type: 'text', default: 'BPC-157', required: true },
  { id: 'notes', label: 'Notes', type: 'multiline', default: 'Keep cold' },
  { id: 'mg', label: 'In vial', type: 'number', default: 10, unit: 'mg' },
  { id: 'mixed', label: 'Date mixed', type: 'date', default: 'today' },
  { id: 'kind', label: 'Kind', type: 'choice', options: ['A', 'B'], default: 'A' },
  { id: 'cold', label: 'Fridge', type: 'boolean', default: true },
  { id: 'n', label: 'No.', type: 'counter', start: 1, step: 1 },
];

describe('Clear', () => {
  it('empties every field, defaults included, and keeps counters where they are', () => {
    const current = { name: 'TB-500', notes: 'x', mg: 50, mixed: '2026-12-01', kind: 'B', cold: true, n: 42 };
    expect(clearedValues(fields, current)).toEqual({ name: '', notes: '', mg: '', mixed: '', kind: '', cold: false, n: 42 });
  });

  it('leaves the given values untouched', () => {
    const current = { name: 'TB-500', n: 3 };
    clearedValues(fields, current);
    expect(current).toEqual({ name: 'TB-500', n: 3 });
  });

  it('marks emptied required fields, which then block printing', () => {
    const cleared = clearedValues(fields, { n: 1 });
    expect([...emptyRequired(fields, cleared)]).toEqual(['name']);
    expect(invalidReason({ schema: 'p1l-template/1', id: 't', name: 'T', media: { size: '30x50' }, fields, elements: [] }, cleared)).toBe('Fill in Name first');
  });
});

describe('Reset', () => {
  it('restores the template defaults, not the last printed values, and keeps counters', () => {
    const current = { name: '', notes: '', mg: '', mixed: '', kind: '', cold: false, n: 7 };
    expect(defaultValues(fields, current, NOW)).toEqual({ name: 'BPC-157', notes: 'Keep cold', mg: 10, mixed: '2026-12-06', kind: 'A', cold: true, n: 7 });
  });

  it('is a no-op (disabled) when the form already holds the defaults', () => {
    const start = initialValues(fields, undefined, NOW);
    expect(sameValues(fields, start, defaultValues(fields, start, NOW))).toBe(true);
    const edited = { ...start, mg: 20 };
    expect(sameValues(fields, edited, defaultValues(fields, edited, NOW))).toBe(false);
    const cleared = clearedValues(fields, start);
    expect(sameValues(fields, cleared, defaultValues(fields, cleared, NOW))).toBe(false);
  });

  it('treats a field without a default as equal only when both are missing', () => {
    const f: Field[] = [{ id: 'a', label: 'A', type: 'text' }];
    expect(sameValues(f, {}, defaultValues(f, {}, NOW))).toBe(true);
    expect(sameValues(f, { a: '' }, defaultValues(f, { a: '' }, NOW))).toBe(false);
  });
});
