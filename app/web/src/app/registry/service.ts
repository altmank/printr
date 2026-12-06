/**
 * Template sync service: owns the merged registry library and the per-source sync state.
 * Startup: load the cached library instantly (offline-safe), then sync quietly in the background.
 * The engine is core's syncRegistry/loadCachedRegistry (docs/registry.md); it is injected so the service is
 * testable and so the app runs before core's sync lands (`registryEngine` stays null until then).
 */
import { useSyncExternalStore } from 'react';
import type { RegistryCache, RegistryLibrary } from '@p1l/core';
import { indexedDbCache, memoryRegistryCache } from './cache';
import { getSources, setSourceState, subscribeSources, type SourceSyncStatus, type TemplateSource } from './sources';

export type { RegistryLibrary };

/** core's syncRegistry/loadCachedRegistry, bound to a source list and cache (see engine.ts). */
export interface RegistryEngine {
  load(sources: readonly TemplateSource[], cache: RegistryCache): Promise<RegistryLibrary>;
  /** Never throws for network/content problems (those are per-source states), only on abort. */
  sync(sources: readonly TemplateSource[], cache: RegistryCache, signal: AbortSignal): Promise<RegistryLibrary>;
}

let engine: RegistryEngine | null = null;
let cache: RegistryCache | null = null;
let library: RegistryLibrary | null = null;
let running: AbortController | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

const getCache = () => (cache ??= typeof indexedDB === 'undefined' ? memoryRegistryCache() : indexedDbCache());

export function setRegistryEngine(e: RegistryEngine | null, c?: RegistryCache): void {
  engine = e;
  if (c) cache = c;
}

export function registryAvailable(): boolean {
  return engine !== null;
}

export function getRegistryLibrary(): RegistryLibrary | null {
  return library;
}

export function subscribeRegistry(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useRegistryLibrary(): RegistryLibrary | null {
  return useSyncExternalStore(subscribeRegistry, () => library, () => library);
}

export function isSyncing(): boolean {
  return running !== null;
}

const enabled = () => getSources().filter((s) => s.enabled);

/** Load what's cached. Never touches the network. */
export async function loadCached(): Promise<void> {
  if (!engine) return;
  library = await engine.load(enabled(), getCache());
  emit();
}

/**
 * Sync enabled sources (or just `onlyId`, which still merges with the others' cache).
 * Resolves when done; a second call while one runs restarts it.
 */
export async function syncNow(onlyId?: string): Promise<void> {
  const list = enabled();
  const targets = onlyId ? list.filter((s) => s.id === onlyId) : list;
  if (!engine) {
    for (const s of targets) setSourceState(s.id, { status: 'error', error: 'Template sync isn’t in this build yet.' });
    return;
  }
  running?.abort();
  const ctl = new AbortController();
  running = ctl;
  for (const s of targets) setSourceState(s.id, { status: 'syncing', error: undefined });
  emit();
  try {
    const lib = await engine.sync(list, getCache(), ctl.signal);
    if (ctl.signal.aborted) return;
    library = lib;
    const now = Date.now();
    for (const r of lib.sources) {
      const status: SourceSyncStatus = r.state === 'cached' ? 'offline' : r.state;
      setSourceState(r.id, {
        status,
        templates: lib.entries.filter((e) => e.source === r.id && e.entry.kind === 'template').length,
        rejected: r.rejected.length,
        error: r.error,
        ...(status === 'updated' || status === 'unchanged' ? { lastSyncedAt: now } : {}),
      });
    }
  } catch (e) {
    if (!ctl.signal.aborted) {
      for (const s of targets) setSourceState(s.id, { status: 'error', error: e instanceof Error ? e.message : String(e) });
    }
  } finally {
    if (running === ctl) running = null;
    emit();
  }
}

let started = false;
/** Call once at app start: cached library now, background sync after. Re-merges when the source list changes. */
export function startRegistry(): () => void {
  if (started || !engine) return () => {};
  started = true;
  void loadCached().then(() => syncNow());
  let last = JSON.stringify(enabled().map((s) => s.url));
  const unsub = subscribeSources(() => {
    const now = JSON.stringify(enabled().map((s) => s.url));
    if (now !== last) {
      last = now;
      void loadCached();
    }
  });
  return () => {
    unsub();
    started = false;
  };
}
