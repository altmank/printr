/**
 * Library search: one list of bundled templates and saved labels, filtered by a free-text query, a category and a
 * label size. Pure, so it is unit-tested without the store or Vite.
 */
import type { Template } from '@p1l/core';

/** A bundled template or a saved label, as the browse screens show it. */
export interface LibraryItem {
  readonly id: string;
  readonly name: string;
  readonly category?: string;
  readonly tags: readonly string[];
  readonly description?: string;
  /** Media size key (`30x50`, `50x80`, or a custom key). */
  readonly size: string;
  readonly template: Template;
  /** True for "My labels" (editable), false for bundled templates. */
  readonly saved: boolean;
  /** Saved labels: last edit (ms). */
  readonly updatedAt?: number;
  /** Synced templates: the registry source's name ("from …"). */
  readonly source?: string;
}

export interface LibraryFilter {
  readonly query?: string;
  /** Category id; undefined = all. */
  readonly category?: string | undefined;
  /** Media size key; undefined = all. */
  readonly size?: string | undefined;
}

/** Lower-case, accents stripped, so "Etiquette" finds "Étiquette". */
export function normalize(s: string): string {
  return s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
}

function tokens(query: string): string[] {
  return normalize(query).split(/\s+/).filter(Boolean);
}

/**
 * Score of one item for the query tokens (higher = better), or 0 when a token matches nothing.
 * Every token must match somewhere; name hits outrank tag hits, which outrank category and description hits.
 */
function score(item: LibraryItem, toks: readonly string[], categoryName: string): number {
  const name = normalize(item.name);
  const words = name.split(/[^\p{L}\p{N}]+/u);
  const tags = item.tags.map(normalize);
  const cat = normalize(`${item.category ?? ''} ${categoryName}`);
  const desc = normalize(item.description ?? '');
  let total = 0;
  for (const t of toks) {
    let best = 0;
    if (name.startsWith(t)) best = 8;
    else if (words.some((w) => w.startsWith(t))) best = 6;
    else if (name.includes(t)) best = 4;
    else if (tags.some((g) => g.startsWith(t))) best = 3;
    else if (cat.includes(t)) best = 2;
    else if (desc.includes(t)) best = 1;
    if (best === 0) return 0;
    total += best;
  }
  return total;
}

/**
 * Items that pass the category and size filters and match every query token, best match first.
 * With an empty query the input order is kept. `categoryNames` maps category ids to display names for matching.
 */
export function filterEntries(
  items: readonly LibraryItem[],
  filter: LibraryFilter,
  categoryNames: ReadonlyMap<string, string> = new Map(),
): LibraryItem[] {
  const pass = items.filter(
    (it) => (!filter.category || it.category === filter.category) && (!filter.size || it.size === filter.size),
  );
  const toks = tokens(filter.query ?? '');
  if (toks.length === 0) return pass;
  return pass
    .map((it, i) => ({ it, i, s: score(it, toks, it.category ? (categoryNames.get(it.category) ?? '') : '') }))
    .filter((r) => r.s > 0)
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((r) => r.it);
}
