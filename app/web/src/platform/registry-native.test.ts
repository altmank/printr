import { describe, expect, it } from 'vitest';
import { capacitorRegistryCache, decodeKey, encodeKey, type FsApi } from './registry-native.ts';

function fakeFs(): FsApi {
  const files = new Map<string, string>();
  return {
    readFile: async ({ path }) => {
      const d = files.get(path);
      if (d === undefined) throw new Error('File does not exist');
      return { data: d };
    },
    writeFile: async ({ path, data }) => void files.set(path, data),
    deleteFile: async ({ path }) => {
      if (!files.delete(path)) throw new Error('File does not exist');
    },
    rename: async ({ from, to }) => {
      files.set(to, files.get(from)!);
      files.delete(from);
    },
    readdir: async ({ path }) => ({
      files: [...files.keys()].filter((k) => k.startsWith(`${path}/`)).map((k) => ({ name: k.slice(path.length + 1) })),
    }),
    mkdir: async () => {},
  };
}

describe('registry-native', () => {
  it('creates the cache folder only when stat says it is missing (no "already exists" rejection to log)', async () => {
    const calls: string[] = [];
    const fs = (exists: boolean) => ({
      ...fakeFs(),
      stat: async () => {
        calls.push('stat');
        if (!exists) throw new Error('File does not exist');
        return { type: 'directory' };
      },
      mkdir: async () => {
        calls.push('mkdir');
      },
    });
    await capacitorRegistryCache(fs(true), 'DATA').set('k', new Uint8Array([1]));
    expect(calls).toEqual(['stat']);
    calls.length = 0;
    await capacitorRegistryCache(fs(false), 'DATA').set('k', new Uint8Array([1]));
    expect(calls).toEqual(['stat', 'mkdir']);
  });

  it('key encoding round-trips and stays one flat, safe file name', () => {
    for (const k of ['', '.', '..', 'registry/default/blob/ab12', 'a b?c=1', 'ünï', '%41']) {
      const e = encodeKey(k);
      expect(e.includes('/') || e.includes(String.fromCharCode(92))).toBe(false);
      expect(['.', '..']).not.toContain(e);
      expect(decodeKey(e)).toBe(k);
    }
    expect(encodeKey('registry/x/state.json')).toBe('registry%2Fx%2Fstate.json'); // same as registry.rs
  });

  it('capacitor cache: set/get/keys/delete with binary data', async () => {
    const c = capacitorRegistryCache(fakeFs(), 'DATA');
    const bytes = Uint8Array.from({ length: 70000 }, (_, i) => i % 256);
    await c.set('registry/s/blob/1', bytes);
    await c.set('registry/s/state.json', new TextEncoder().encode('{}'));
    await c.set('registry/t/state.json', new Uint8Array([1]));
    expect(await c.get('registry/s/blob/1')).toEqual(bytes);
    expect(await c.get('missing')).toBeUndefined();
    expect(await c.keys('registry/s/')).toEqual(['registry/s/blob/1', 'registry/s/state.json']);
    await c.set('registry/s/state.json', new Uint8Array([9]));
    expect(await c.get('registry/s/state.json')).toEqual(new Uint8Array([9]));
    await c.delete('registry/s/blob/1');
    await c.delete('registry/s/blob/1');
    expect(await c.keys('registry/')).toEqual(['registry/s/state.json', 'registry/t/state.json']);
  });
});
