import type { MediaSpec } from '@p1l/core';
import { useMemo } from 'react';
import { getCatalogEntry, useCatalog, type Catalog, type CatalogEntry } from '@/library/catalog';
import { useLabels, type SavedLabel } from '@/library/store';
import { filterEntries, type LibraryItem } from './filter';

/** What the library screens derive from the catalog, computed once per catalog version. */
export interface LibraryView {
  readonly catalog: Catalog;
  readonly categoryNames: ReadonlyMap<string, string>;
  readonly categoryCounts: ReadonlyMap<string, number>;
  /** Library templates (bundled, then synced) as items. */
  readonly bundledItems: readonly LibraryItem[];
}

const views = new WeakMap<Catalog, LibraryView>();

export function libraryView(catalog: Catalog): LibraryView {
  let v = views.get(catalog);
  if (!v) {
    const counts = new Map<string, number>();
    for (const e of catalog.templates) if (e.category) counts.set(e.category, (counts.get(e.category) ?? 0) + 1);
    v = {
      catalog,
      categoryNames: new Map(catalog.categories.map((c) => [c.id, c.name])),
      categoryCounts: counts,
      bundledItems: catalog.templates.map(catalogItem),
    };
    views.set(catalog, v);
  }
  return v;
}

/** The live library view: re-renders quietly when synced templates change. */
export function useLibraryView(): LibraryView {
  return libraryView(useCatalog());
}

/** Size key for filtering, the same key the catalog gives its entries: the preset name or `<w>x<l>` in mm. */
export function sizeKeyOf(media: MediaSpec): string {
  return media.size ?? `${media.widthMm ?? 0}x${media.lengthMm ?? 0}`;
}

export function catalogItem(e: CatalogEntry): LibraryItem {
  return {
    id: e.id,
    name: e.name,
    ...(e.category ? { category: e.category } : {}),
    tags: e.tags,
    ...(e.description ? { description: e.description } : {}),
    size: e.sizeKey,
    template: e.template,
    saved: false,
    ...(e.source ? { source: e.source.name } : {}),
  };
}

/** A saved label inherits the category and tags of the template it was made from when it has none of its own. */
export function savedItem(l: SavedLabel): LibraryItem {
  const t = l.template;
  const src = l.sourceTemplateId ? getCatalogEntry(l.sourceTemplateId) : undefined;
  const category = t.category ?? src?.category;
  const description = t.description ?? src?.description;
  return {
    id: l.id,
    name: t.name,
    ...(category ? { category } : {}),
    tags: t.tags ?? src?.tags ?? [],
    ...(description ? { description } : {}),
    size: sizeKeyOf(t.media),
    template: t,
    saved: true,
    updatedAt: l.updatedAt,
  };
}

/** Saved labels as library items (newest first), memoised on the store snapshot. */
export function useSavedItems(): readonly LibraryItem[] {
  const labels = useLabels();
  return useMemo(() => labels.map(savedItem), [labels]);
}

export interface LibrarySearchResult {
  /** Matching saved labels ("My labels"). */
  readonly saved: LibraryItem[];
  /** Matching bundled templates. */
  readonly templates: LibraryItem[];
  /** True when a query, category or size narrows the lists. */
  readonly active: boolean;
}

/** Filters bundled templates and saved labels by name, tags, description and category. */
export function useLibrarySearch(query: string, category?: string, size?: string): LibrarySearchResult {
  const savedAll = useSavedItems();
  const { bundledItems, categoryNames } = useLibraryView();
  return useMemo(() => {
    const filter = { query, category, size };
    return {
      saved: filterEntries(savedAll, filter, categoryNames),
      templates: filterEntries(bundledItems, filter, categoryNames),
      active: query.trim() !== '' || !!category || !!size,
    };
  }, [savedAll, bundledItems, categoryNames, query, category, size]);
}
