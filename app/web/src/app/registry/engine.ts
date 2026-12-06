/** Binds core's registry sync to the app: the source list, the platform's native cache (or IndexedDB), fetch. */
import { loadCachedRegistry, syncRegistry } from '@p1l/core';
import { getPlatform } from '@/platform';
import { indexedDbCache } from './cache';
import { setRegistryEngine, startRegistry, type RegistryEngine } from './service';
import type { TemplateSource } from './sources';

const toCore = (list: readonly TemplateSource[]) => list.map(({ id, url, name }) => ({ id, url, name }));

export const coreRegistryEngine: RegistryEngine = {
  load: (sources, cache) => loadCachedRegistry(toCore(sources), { cache }),
  sync: (sources, cache, signal) => syncRegistry(toCore(sources), { cache, signal }),
};

/** Call once at startup. Native cache on Android/desktop (infra 5866d61), IndexedDB in a plain browser. */
export function initRegistry(): () => void {
  let cache;
  try {
    cache = getPlatform().registryCache;
  } catch {
    cache = undefined;
  }
  setRegistryEngine(coreRegistryEngine, cache ?? (typeof indexedDB === 'undefined' ? undefined : indexedDbCache()));
  return startRegistry();
}
