import type { Template } from '@p1l/core';
import { describe, expect, it } from 'vitest';
import type { HistoryEntry } from '@/library/store';
import { dayTitle, filterHistory, groupByDay, presetTarget, sameTemplate } from './historyView';

const JAR: Template = {
  schema: 'p1l-template/1',
  id: 'kitchen/jar',
  name: 'Pantry Jar',
  media: { size: '30x50' },
  fields: [
    { id: 'contents', type: 'text', label: 'Contents' },
    { id: 'note', type: 'text', label: 'Note' },
  ],
  elements: [],
};

const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).getTime();
const NOW = at(2026, 12, 6, 15);
const entry = (id: string, printedAt: number, contents: string, extra: Partial<HistoryEntry> = {}): HistoryEntry => ({
  id, printedAt, labelId: JAR.id, name: JAR.name, template: JAR, values: { contents }, copies: 1, via: 'app', ...extra,
});

describe('days', () => {
  it('names today and yesterday', () => {
    expect(dayTitle(at(2026, 12, 6, 1), NOW)).toBe('Today');
    expect(dayTitle(at(2026, 12, 5, 23), NOW)).toBe('Yesterday');
    expect(dayTitle(at(2025, 3, 1), NOW)).toMatch(/2025/);
  });
  it('groups consecutive entries by local day', () => {
    const g = groupByDay([entry('a', at(2026, 12, 6, 9), 'x'), entry('b', at(2026, 12, 6, 8), 'y'), entry('c', at(2026, 12, 4), 'z')], NOW);
    expect(g.map((x) => [x.title, x.entries.length])).toEqual([['Today', 2], [expect.any(String), 1]]);
  });
});

describe('filterHistory', () => {
  const list = [entry('a', NOW, 'Basmati rice'), entry('b', NOW, 'Oats', { name: 'Freezer bag' })];
  it('matches every word in names and values', () => {
    expect(filterHistory(list, 'rice').map((e) => e.id)).toEqual(['a']);
    expect(filterHistory(list, 'FREEZER oats').map((e) => e.id)).toEqual(['b']);
    expect(filterHistory(list, 'rice oats')).toEqual([]);
    expect(filterHistory(list, '  ')).toBe(list);
  });
});

describe('presetTarget', () => {
  it('uses the label as it is now and drops values of removed fields', () => {
    const now: Template = { ...JAR, fields: [JAR.fields![0]!] };
    const e = entry('a', NOW, 'Rice', { values: { contents: 'Rice', note: 'old' } });
    expect(presetTarget(e, () => JAR)?.values).toEqual({ contents: 'Rice', note: 'old' });
    expect(presetTarget(e, () => now)).toMatchObject({ templateId: JAR.id, values: { contents: 'Rice' } });
    expect(presetTarget(e, () => undefined)).toBeUndefined();
    expect(presetTarget({ ...e, labelId: undefined } as unknown as HistoryEntry, () => JAR)).toBeUndefined();
  });
  it('compares templates by content', () => {
    expect(sameTemplate(JAR, structuredClone(JAR))).toBe(true);
    expect(sameTemplate(JAR, { ...JAR, name: 'x' })).toBe(false);
  });
});
