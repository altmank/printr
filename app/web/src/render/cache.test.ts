import type { Template } from '@p1l/core';
import { describe, expect, it } from 'vitest';
import { fnv1a, Lru, thumbKey } from './cache';

const TEMPLATE: Template = {
  schema: 'p1l-template/1',
  id: 'kitchen/pantry-jar',
  name: 'Pantry Jar',
  media: { size: '30x50' },
  fields: [{ id: 'contents', type: 'text', label: 'Contents' }],
  elements: [{ id: 'contents', type: 'text', x: 12, y: 12, w: 360, h: 80, text: '{contents}' }],
};

describe('Lru', () => {
  it('evicts the least recently set entry past its capacity', () => {
    const lru = new Lru<number>(2);
    lru.set('a', 1);
    lru.set('b', 2);
    lru.set('c', 3);
    expect(lru.size).toBe(2);
    expect(lru.get('a')).toBeUndefined();
    expect(lru.get('b')).toBe(2);
    expect(lru.get('c')).toBe(3);
  });

  it('a get refreshes an entry so the next eviction takes another', () => {
    const lru = new Lru<string>(3);
    lru.set('a', 'A');
    lru.set('b', 'B');
    lru.set('c', 'C');
    expect(lru.get('a')).toBe('A');
    lru.set('d', 'D');
    expect(lru.get('b')).toBeUndefined();
    expect(lru.get('a')).toBe('A');
    expect(lru.get('c')).toBe('C');
    expect(lru.get('d')).toBe('D');
  });

  it('re-setting a key replaces its value, refreshes it and does not grow', () => {
    const lru = new Lru<number>(2);
    lru.set('a', 1);
    lru.set('b', 2);
    lru.set('a', 10);
    expect(lru.size).toBe(2);
    lru.set('c', 3);
    expect(lru.get('b')).toBeUndefined();
    expect(lru.get('a')).toBe(10);
  });

  it('a miss changes nothing', () => {
    const lru = new Lru<number>(2);
    lru.set('a', 1);
    lru.set('b', 2);
    expect(lru.get('zzz')).toBeUndefined();
    lru.set('c', 3);
    expect(lru.get('a')).toBeUndefined();
    expect(lru.get('b')).toBe(2);
  });
});

describe('thumbKey', () => {
  it('is stable for equal content, even across separate copies', () => {
    const copy = structuredClone(TEMPLATE);
    expect(thumbKey(copy, { contents: 'Rice' }, 2)).toBe(thumbKey(TEMPLATE, { contents: 'Rice' }, 2));
    expect(thumbKey(TEMPLATE, undefined, 1)).toBe(thumbKey(TEMPLATE, {}, 1));
  });

  it('changes when the template, values, scale or theme change', () => {
    const base = thumbKey(TEMPLATE, { contents: 'Rice' }, 2, 'light');
    const keys = [
      thumbKey({ ...TEMPLATE, name: 'Other' }, { contents: 'Rice' }, 2, 'light'),
      thumbKey(TEMPLATE, { contents: 'Oats' }, 2, 'light'),
      thumbKey(TEMPLATE, { contents: 'Rice' }, 3, 'light'),
      thumbKey(TEMPLATE, { contents: 'Rice' }, 2, 'dark'),
    ];
    for (const k of keys) expect(k).not.toBe(base);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('has the shape template:values:scale:theme', () => {
    expect(thumbKey(TEMPLATE, {}, 2, 'dark')).toMatch(/^[0-9a-z]+:[0-9a-z]+:2:dark$/);
    expect(thumbKey(TEMPLATE, {}, 2).endsWith(':2:')).toBe(true);
  });
});

describe('fnv1a', () => {
  it('matches the reference FNV-1a 32-bit values', () => {
    expect(fnv1a('')).toBe((2166136261).toString(36));
    expect(fnv1a('a')).toBe((0xe40c292c).toString(36));
    expect(fnv1a('foobar')).toBe((0xbf9cf968).toString(36));
  });
});
