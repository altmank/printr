/** Storage for synced registries: raw bytes by string key. Apps supply one (IndexedDB, Capacitor/Tauri fs). */
export interface RegistryCache {
  get(key: string): Promise<Uint8Array | undefined>;
  set(key: string, bytes: Uint8Array): Promise<void>;
  delete(key: string): Promise<void>;
  /** Every stored key that starts with `prefix`. */
  keys(prefix: string): Promise<string[]>;
}

/** In-memory cache (tests, or a session without storage). */
export function memoryCache(): RegistryCache {
  const store = new Map<string, Uint8Array>();
  return {
    get: async (key) => store.get(key),
    set: async (key, bytes) => void store.set(key, bytes.slice()),
    delete: async (key) => void store.delete(key),
    keys: async (prefix) => [...store.keys()].filter((k) => k.startsWith(prefix)),
  };
}
