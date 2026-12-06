import type { Field } from '@p1l/core';
import { describe, expect, it } from 'vitest';
import { isoDate, rollValues } from './dates';

const fields: Field[] = [
  { id: 'contents', type: 'text', label: 'Contents' },
  { id: 'opened', type: 'date', label: 'Date opened' },
  { id: 'best_by', type: 'date', label: 'Best by' },
  { id: 'portions', type: 'number', label: 'Portions' },
  { id: 'fragile', type: 'boolean', label: 'Fragile' },
];

/** 5 Dec 2026, mid-afternoon local time (the time of day must not matter). */
const NOW = new Date(2026, 11, 5, 15, 30);

describe('isoDate', () => {
  it('formats the local date with zero padding', () => {
    expect(isoDate(new Date(2027, 0, 3, 23, 59))).toBe('2027-01-03');
  });
});

describe('rollValues', () => {
  it('moves the first date to today and keeps the other dates at the same offset', () => {
    const out = rollValues(fields, { contents: 'Rice', opened: '2026-11-28', best_by: '2027-02-10' }, NOW);
    expect(out).toEqual({ contents: 'Rice', opened: '2026-12-05', best_by: '2027-02-17' });
  });

  it('rolls across month and year ends', () => {
    const out = rollValues(fields, { opened: '2026-12-01', best_by: '2026-12-31' }, NOW);
    expect(out).toEqual({ opened: '2026-12-05', best_by: '2027-01-04' });
  });

  it('anchors on the first date field that has a date, skipping empty ones', () => {
    const out = rollValues(fields, { opened: 'today', best_by: '2026-12-01' }, NOW);
    expect(out).toEqual({ opened: 'today', best_by: '2026-12-05' });
  });

  it('never rolls dates backwards', () => {
    const last = { opened: '2026-12-20', best_by: '2027-01-20' };
    expect(rollValues(fields, last, NOW)).toEqual(last);
  });

  it('leaves values unchanged when they are from today', () => {
    const last = { opened: '2026-12-05', best_by: '2026-12-12' };
    expect(rollValues(fields, last, NOW)).toEqual(last);
  });

  it('drops values for fields that no longer exist', () => {
    const out = rollValues(fields, { contents: 'Oats', removed: 'gone', opened: '2026-12-04' }, NOW);
    expect(out).toEqual({ contents: 'Oats', opened: '2026-12-05' });
    expect('removed' in out).toBe(false);
  });

  it('keeps non-date values as they are, including falsy ones', () => {
    const out = rollValues(fields, { contents: '', portions: 0, fragile: false }, NOW);
    expect(out).toEqual({ contents: '', portions: 0, fragile: false });
  });

  it('returns nothing without last values or fields', () => {
    expect(rollValues(fields, undefined, NOW)).toEqual({});
    expect(rollValues(undefined, { opened: '2026-12-01' }, NOW)).toEqual({});
  });
});
