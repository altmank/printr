import { beforeEach, describe, expect, it } from 'vitest';
import { memoryRegistryCache } from './cache';
import type { RegistryLibrary } from '@p1l/core';
import { setRegistryEngine, syncNow, getRegistryLibrary, type RegistryEngine } from './service';
import {
  __resetSources, addSource, getSourceState, githubRepoOf, isMyRepo, setSourceMine, getSources, moveSource, normaliseSourceUrl, removeSource, setSourceEnabled,
} from './sources';

// node has no localStorage: a minimal in-memory one for the sources store
const mem = new Map<string, string>();
globalThis.localStorage ??= {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
  key: (i: number) => [...mem.keys()][i] ?? null,
  get length() { return mem.size; },
} as Storage;

beforeEach(() => {

  __resetSources();
  setRegistryEngine(null);
});

describe('normaliseSourceUrl', () => {
  it('maps GitHub repos to their raw main branch', () => {
    expect(normaliseSourceUrl('github.com/you/labels')).toBe('https://raw.githubusercontent.com/you/labels/main/');
    expect(normaliseSourceUrl('https://github.com/you/labels.git')).toBe('https://raw.githubusercontent.com/you/labels/main/');
    expect(normaliseSourceUrl('https://github.com/you/labels/tree/dev/registry')).toBe('https://raw.githubusercontent.com/you/labels/dev/registry/');
  });
  it('strips index.json and adds a trailing slash', () => {
    expect(normaliseSourceUrl('https://example.com/reg/index.json')).toBe('https://example.com/reg/');
    expect(normaliseSourceUrl('example.com/reg')).toBe('https://example.com/reg/');
  });
  it('refuses plain http except localhost', () => {
    expect(() => normaliseSourceUrl('http://example.com/')).toThrow(/https/);
    expect(normaliseSourceUrl('http://localhost:8080/r')).toBe('http://localhost:8080/r/');
  });
});

describe('sources', () => {
  it('starts with no sources on a new install', () => {
    localStorage.removeItem('printr.templateSources');
    __resetSources(true);
    expect(getSources()).toEqual([]);
  });
  it('keeps an old built-in source as an ordinary removable source', () => {
    const old = 'https://raw.githubusercontent.com/altmank/printr-templates/main/';
    localStorage.setItem('printr.templateSources', JSON.stringify({
      sources: [{ id: 'printr', url: old, name: 'PrintR templates', enabled: true, builtin: true }],
      state: { printr: { status: 'unchanged', templates: 74, lastSyncedAt: 1 } },
    }));
    __resetSources(true);
    expect(getSources()).toEqual([{ id: 'printr', url: old, name: 'PrintR templates', enabled: true }]);
    expect(getSourceState('printr').templates).toBe(74);
    removeSource('printr');
    expect(getSources()).toEqual([]);
    __resetSources(true);
    expect(getSources()).toEqual([]);
  });
  it("marks a source as the user's own registry, and keeps the mark across restarts", () => {
    const a = addSource('github.com/me/labels');
    expect(isMyRepo('me/labels')).toBe(false);
    setSourceMine(a.id, true);
    expect(isMyRepo('me/labels')).toBe(true);
    __resetSources(true);
    expect(getSources()[0]!.mine).toBe(true);
    setSourceMine(a.id, false);
    expect(isMyRepo('me/labels')).toBe(false);
  });
  it('knows which sources are GitHub repos', () => {
    expect(githubRepoOf('https://raw.githubusercontent.com/you/labels/main/')).toBe('you/labels');
    expect(githubRepoOf('https://example.com/reg/')).toBeNull();
  });
  it('adds, reorders, toggles and removes; rejects duplicates', () => {
    const a = addSource('github.com/team/labels');
    expect(a.name).toBe('team/labels');
    expect(() => addSource('https://github.com/team/labels')).toThrow(/already/);
    const b = addSource('example.com/reg');
    moveSource(b.id, -1);
    expect(getSources()[0]!.id).toBe(b.id);
    setSourceEnabled(a.id, false);
    expect(getSources()[1]!.enabled).toBe(false);
    removeSource(a.id);
    expect(getSources().map((s) => s.id)).toEqual([b.id]);
  });
});

describe('syncNow', () => {
  it('reports per-source status and stores the merged library', async () => {
    const library = {
      sources: [{ id: 'printr', url: 'x', state: 'updated', downloaded: 1, rejected: [{ path: 'a', issues: [], kept: true }, { path: 'b', issues: [], kept: false }] }],
      entries: [{ source: 'printr', entry: { kind: 'template', id: 'kitchen/jar' } }],
    } as unknown as RegistryLibrary;
    const engine: RegistryEngine = { load: async () => library, sync: async () => library };
    setRegistryEngine(engine, memoryRegistryCache());
    await syncNow();
    expect(getRegistryLibrary()).toBe(library);
    expect(getSourceState('printr')).toMatchObject({ status: 'updated', templates: 1, rejected: 2 });
    expect(getSourceState('printr').lastSyncedAt).toBeTypeOf('number');
  });
  it('marks sources as errored when the engine throws, keeping the last sync time', async () => {
    setRegistryEngine({ load: async () => ({}) as RegistryLibrary, sync: async () => { throw new Error('boom'); } });
    const src = addSource('github.com/you/labels');
    await syncNow(src.id);
    expect(getSourceState(src.id)).toMatchObject({ status: 'error', error: 'boom' });
  });
});
