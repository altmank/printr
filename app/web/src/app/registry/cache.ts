/**
 * IndexedDB implementation of core's `RegistryCache` (docs/registry.md): raw bytes by string key.
 * Works in browsers, the Tauri webview and the Capacitor webview. Infra may swap in a native cache later.
 */
import type { RegistryCache } from '@p1l/core';

export type { RegistryCache };

const DB = 'printr-registry';
const STORE = 'files';

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export function indexedDbCache(name = DB): RegistryCache {
  let db: Promise<IDBDatabase> | null = null;
  const open = () =>
    (db ??= new Promise((resolve, reject) => {
      const r = indexedDB.open(name, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    }));
  const tx = async (mode: IDBTransactionMode) => (await open()).transaction(STORE, mode).objectStore(STORE);

  return {
    async get(key) {
      const v = (await req((await tx('readonly')).get(key))) as Uint8Array | ArrayBuffer | undefined;
      return v === undefined ? undefined : v instanceof Uint8Array ? v : new Uint8Array(v);
    },
    async set(key, bytes) {
      await req((await tx('readwrite')).put(bytes, key));
    },
    async delete(key) {
      await req((await tx('readwrite')).delete(key));
    },
    async keys(prefix) {
      const range = IDBKeyRange.bound(prefix, `${prefix}￿`);
      return ((await req((await tx('readonly')).getAllKeys(range))) as IDBValidKey[]).map(String);
    },
  };
}

/** In-memory cache for tests and environments without IndexedDB. */
export function memoryRegistryCache(): RegistryCache {
  const m = new Map<string, Uint8Array>();
  return {
    get: async (k) => m.get(k),
    set: async (k, b) => void m.set(k, b),
    delete: async (k) => void m.delete(k),
    keys: async (p) => [...m.keys()].filter((k) => k.startsWith(p)),
  };
}
