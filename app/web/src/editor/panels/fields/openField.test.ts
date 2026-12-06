import { afterEach, describe, expect, it, vi } from 'vitest';
import { readOpenField, writeOpenField } from './FieldsPanel';

describe('open field card memory (#5)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('remembers the open card per label route', () => {
    const map = new Map<string, string>();
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
      removeItem: (k: string) => void map.delete(k),
    });
    writeOpenField('#/edit/my%2Fa', 'tag');
    expect(readOpenField('#/edit/my%2Fa')).toBe('tag');
    expect(readOpenField('#/edit/my%2Fb')).toBeNull();
    writeOpenField('#/edit/my%2Fa', null);
    expect(readOpenField('#/edit/my%2Fa')).toBeNull();
  });

  it('starts closed when storage is unavailable', () => {
    vi.stubGlobal('sessionStorage', { getItem: () => { throw new Error('denied'); } });
    expect(readOpenField('#/edit/x')).toBeNull();
  });
});
