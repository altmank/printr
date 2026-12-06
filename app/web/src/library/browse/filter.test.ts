import type { Template } from '@p1l/core';
import { describe, expect, it } from 'vitest';
import { filterEntries, normalize, type LibraryItem } from './filter';

function item(id: string, name: string, extra: Partial<LibraryItem> = {}): LibraryItem {
  const template: Template = { schema: 'p1l-template/1', id, name, media: { size: '30x50' }, elements: [] };
  return { id, name, tags: [], size: '30x50', template, saved: false, ...extra };
}

const items: LibraryItem[] = [
  item('kitchen/pantry-jar', 'Pantry jar', { category: 'kitchen', tags: ['food', 'date'], description: 'Contents and best-before date.' }),
  item('pipes/pipe-marker', 'Pipe marker', { category: 'pipes', tags: ['flow', 'plumbing'] }),
  item('signs/caution', 'Caution sign', { category: 'safety', tags: ['warning'], size: '50x80' }),
  item('my/a1', 'Spice drawer', { category: 'kitchen', tags: [], saved: true }),
  item('cables/flag', 'Cable flag', { category: 'cables', description: 'Wraps around a cable; pairs with a pipe tag.' }),
];
const names = new Map([['kitchen', 'Kitchen & pantry'], ['pipes', 'Pipes & plumbing'], ['safety', 'Safety'], ['cables', 'Cables']]);

const ids = (r: LibraryItem[]) => r.map((x) => x.id);

describe('filterEntries', () => {
  it('keeps input order with no query', () => {
    expect(ids(filterEntries(items, {}))).toEqual(ids(items));
  });

  it('filters by category and size', () => {
    expect(ids(filterEntries(items, { category: 'kitchen' }))).toEqual(['kitchen/pantry-jar', 'my/a1']);
    expect(ids(filterEntries(items, { size: '50x80' }))).toEqual(['signs/caution']);
    expect(filterEntries(items, { category: 'kitchen', size: '50x80' })).toEqual([]);
  });

  it('matches name, tags, category name and description, best first', () => {
    // "pipe": name prefix (Pipe marker) beats a description hit (Cable flag).
    expect(ids(filterEntries(items, { query: 'pipe' }))).toEqual(['pipes/pipe-marker', 'cables/flag']);
    expect(ids(filterEntries(items, { query: 'warn' }))).toEqual(['signs/caution']);
    expect(ids(filterEntries(items, { query: 'pantry' }, names))).toEqual(['kitchen/pantry-jar', 'my/a1']); // name, then category name
    expect(ids(filterEntries(items, { query: 'plumbing' }, names))).toEqual(['pipes/pipe-marker']);
    expect(ids(filterEntries(items, { query: 'best-before' }))).toEqual(['kitchen/pantry-jar']);
  });

  it('requires every token to match', () => {
    expect(ids(filterEntries(items, { query: 'jar date' }))).toEqual(['kitchen/pantry-jar']);
    expect(filterEntries(items, { query: 'jar caution' })).toEqual([]);
  });

  it('is case and accent insensitive', () => {
    expect(ids(filterEntries(items, { query: '  SPÎCE ' }))).toEqual(['my/a1']);
    expect(normalize('Étiquette')).toBe('etiquette');
  });

  it('combines query with filters', () => {
    expect(ids(filterEntries(items, { query: 'kitchen', category: 'kitchen' }))).toEqual(['kitchen/pantry-jar', 'my/a1']);
    expect(filterEntries(items, { query: 'pipe', category: 'safety' })).toEqual([]);
  });
});
