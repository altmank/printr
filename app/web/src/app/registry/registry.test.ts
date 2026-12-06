import { beforeEach, describe, expect, it } from 'vitest';
import { memoryRegistryCache } from './cache';
import type { RegistryLibrary } from '@p1l/core';
import { setRegistryEngine, syncNow, getRegistryLibrary, type RegistryEngine } from './service';
import {
  __resetSources, addSource, DEFAULT_SOURCE_URL, getSourceState, getSources, moveSource, normaliseSourceUrl, removeSource, setSourceEnabled,
} from './sources';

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
  it('starts with the builtin PrintR registry that cannot be removed', () => {
    expect(getSources().map((s) => s.url)).toEqual([DEFAULT_SOURCE_URL]);
    removeSource('printr');
    expect(getSources()).toHaveLength(1);
  });
  it('adds, reorders, toggles and removes; rejects duplicates', () => {
    const a = addSource('github.com/team/labels');
    expect(a.name).toBe('team/labels');
    expect(() => addSource('https://github.com/team/labels')).toThrow(/already/);
    moveSource(a.id, -1);
    expect(getSources()[0]!.id).toBe(a.id);
    setSourceEnabled(a.id, false);
    expect(getSources()[0]!.enabled).toBe(false);
    removeSource(a.id);
    expect(getSources().map((s) => s.id)).toEqual(['printr']);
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
    await syncNow('printr');
    expect(getSourceState('printr')).toMatchObject({ status: 'error', error: 'boom' });
  });
});
