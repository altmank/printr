/**
 * Minimal async key-value store over IndexedDB (one database, named object stores).
 * Falls back to memory where IndexedDB is missing (vitest in Node, private modes that block it).
 */
export interface KvStore<T> {
  getAll(): Promise<T[]>;
  get(key: string): Promise<T | undefined>;
  put(key: string, value: T): Promise<void>;
  delete(key: string): Promise<void>;
  clear(): Promise<void>;
}

const DB_NAME = 'p1l';
/** v2 added print history (`history` + its deduplicated template snapshots, `historyTemplates`) and `presets`. */
const DB_VERSION = 2;
export const STORES = ['labels', 'prints', 'history', 'historyTemplates', 'presets'] as const;
export type StoreName = (typeof STORES)[number];

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      for (const name of STORES) if (!req.result.objectStoreNames.contains(name)) req.result.createObjectStore(name);
    };
    req.onsuccess = () => {
      // A newer version opened in another window: let it upgrade instead of blocking it.
      req.result.onversionchange = () => req.result.close();
      resolve(req.result);
    };
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
    req.onblocked = () => reject(new Error('IndexedDB open blocked by another tab'));
  });
  return dbPromise;
}

function request<R>(store: StoreName, mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<R>): Promise<R> {
  return openDb().then(
    (db) =>
      new Promise<R>((resolve, reject) => {
        const tx = db.transaction(store, mode);
        const req = run(tx.objectStore(store));
        tx.oncomplete = () => resolve(req.result);
        tx.onerror = () => reject(tx.error ?? req.error ?? new Error('IndexedDB request failed'));
        tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
      }),
  );
}

function idbStore<T>(name: StoreName): KvStore<T> {
  return {
    getAll: () => request(name, 'readonly', (s) => s.getAll() as IDBRequest<T[]>),
    get: (key) => request(name, 'readonly', (s) => s.get(key) as IDBRequest<T | undefined>),
    put: (key, value) => request(name, 'readwrite', (s) => s.put(value, key)).then(() => undefined),
    delete: (key) => request(name, 'readwrite', (s) => s.delete(key)).then(() => undefined),
    clear: () => request(name, 'readwrite', (s) => s.clear()).then(() => undefined),
  };
}

export function memoryStore<T>(): KvStore<T> {
  const m = new Map<string, T>();
  return {
    getAll: async () => [...m.values()].map((v) => structuredClone(v)),
    get: async (k) => (m.has(k) ? structuredClone(m.get(k)) : undefined),
    put: async (k, v) => void m.set(k, structuredClone(v)),
    delete: async (k) => void m.delete(k),
    clear: async () => m.clear(),
  };
}

export function kvStore<T>(name: StoreName): KvStore<T> {
  return typeof indexedDB === 'undefined' ? memoryStore<T>() : idbStore<T>(name);
}
