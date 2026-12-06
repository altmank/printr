/**
 * The bundled library (`library/**` at the repo root), loaded at build time and parsed with core.
 * Until Content ships templates, the in-folder samples (`./samples`) stand in so the screens have data.
 */
import type { AssetResolver, Component, Layout, Template } from '@p1l/core';
import { useSyncExternalStore } from 'react';
import { getRegistryLibrary, subscribeRegistry, type RegistryLibrary } from '@/app/registry/service';
import { getSources, subscribeSources, type TemplateSource } from '@/app/registry/sources';
import { buildCatalog, mergeRegistry, type Catalog, type CatalogEntry } from './catalog-core';

const LIBRARY_ROOT = '../../../../library/';
const libraryModules = import.meta.glob<unknown>('../../../../library/**/*.json', { eager: true, import: 'default' });
const sampleModules = import.meta.glob<unknown>('./samples/*.json', { eager: true, import: 'default' });

function load(): Catalog {
  const real = buildCatalog(libraryModules, LIBRARY_ROOT);
  if (real.templates.length > 0) return { ...real, usingSamples: false };
  const samples = buildCatalog(sampleModules, './samples/');
  return {
    ...samples,
    components: new Map([...samples.components, ...real.components]),
    layouts: new Map([...samples.layouts, ...real.layouts]),
    usingSamples: true,
  };
}

/** The bundled library only (build time). Screens use `useCatalog()`, which adds synced registry templates. */
export const catalog: Catalog = load();

// Live catalog: bundled + registry, rebuilt when the registry library or the source names change. Quiet by design:
// subscribers re-render, nothing toasts.
let merged: { reg: RegistryLibrary | null; sources: readonly TemplateSource[]; value: Catalog } | undefined;
let byId = new Map(catalog.templates.map((e) => [e.id, e]));

/** Bundled + synced templates (bundled ids win), current as of now. */
export function getCatalog(): Catalog {
  const reg = getRegistryLibrary();
  const sources = getSources();
  if (!merged || merged.reg !== reg || merged.sources !== sources) {
    const names = new Map(sources.map((x) => [x.id, x.name]));
    const value = mergeRegistry(catalog, reg, (id) => names.get(id) ?? id);
    merged = { reg, sources, value };
    byId = new Map(value.templates.map((e) => [e.id, e]));
  }
  return merged.value;
}

export function subscribeCatalog(cb: () => void): () => void {
  const a = subscribeRegistry(cb);
  const b = subscribeSources(cb);
  return () => {
    a();
    b();
  };
}

export function useCatalog(): Catalog {
  return useSyncExternalStore(subscribeCatalog, getCatalog, getCatalog);
}

export function getCatalogEntry(id: string): CatalogEntry | undefined {
  getCatalog();
  return byId.get(id);
}
/** A library template by id: bundled, or synced from a registry. */
export function getBundledTemplate(id: string): Template | undefined {
  return getCatalogEntry(id)?.template;
}
/** A component by id: bundled first, then the synced registry (registry templates reference their own). */
export function getComponent(id: string): Component | undefined {
  return catalog.components.get(id) ?? getRegistryLibrary()?.getComponent(id);
}
export function getLayout(id: string): Layout | undefined {
  return catalog.layouts.get(id) ?? getRegistryLibrary()?.getLayout(id);
}
/** Image resolver for a synced template (its images live in its registry), undefined for bundled ones. */
export function assetsFor(templateId: string): AssetResolver | undefined {
  const source = getCatalogEntry(templateId)?.source?.id;
  return source ? getRegistryLibrary()?.assets(source) : undefined;
}
/** Lookups for core `layout`/`render`/`validate` options. */
export const libraryLookups = { getComponent, getLayout } as const;

export type { Catalog, CatalogCategory, CatalogEntry } from './catalog-core';
