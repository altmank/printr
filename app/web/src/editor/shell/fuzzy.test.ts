import { describe, expect, it } from 'vitest';
import { fuzzyFilter, fuzzyScore } from './fuzzy';

describe('fuzzy', () => {
  it('matches subsequences, case-insensitively', () => {
    expect(fuzzyScore('dup', 'Duplicate')).not.toBeNull();
    expect(fuzzyScore('bf', 'Bring forward')).not.toBeNull();
    expect(fuzzyScore('xyz', 'Duplicate')).toBeNull();
  });

  it('empty query keeps every item in order', () => {
    const items = ['Undo', 'Redo', 'Copy'];
    expect(fuzzyFilter(items, '', (i) => [i])).toEqual(items);
  });

  it('ranks prefix and word-start matches first', () => {
    const items = ['Send backward', 'Bring to front', 'Bring forward'];
    expect(fuzzyFilter(items, 'bring', (i) => [i]).sort()).toEqual(['Bring forward', 'Bring to front']);
    expect(fuzzyFilter(items, 'back', (i) => [i])[0]).toBe('Send backward');
    expect(fuzzyFilter(['Ungroup', 'Group'], 'group', (i) => [i])[0]).toBe('Group');
  });

  it('searches every key of an item', () => {
    const items = [{ label: 'Insert ellipse', kw: 'circle oval' }];
    expect(fuzzyFilter(items, 'circle', (i) => [i.label, i.kw])).toHaveLength(1);
  });
});
