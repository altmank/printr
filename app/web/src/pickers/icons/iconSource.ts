/**
 * Icon source for the picker: the same three calls as core's icon API (`listIconSets`, `searchIcons`, `getIconSvg`).
 * Core (Iconify JSON for Lucide, Tabler and MDI, each set a lazy chunk) is the source. Only if core throws, for example
 * when a set's chunk fails to load, does it switch for good to a lucide-react fallback, loaded on demand so it is never
 * fetched while core works.
 *
 * The ranking and naming helpers are pure and exported for tests (and for the fallback, which uses them).
 */
import { getIconSvg, listIconSets, searchIcons, type IconHit, type IconSearchOptions, type IconSetInfo } from '@p1l/core';

export type { IconHit, IconSearchOptions, IconSetInfo };

export interface SvgOptions {
  strokeWidth?: number;
}

/** The shape of core's icon API. */
export interface IconSource {
  listIconSets(): Promise<readonly IconSetInfo[]>;
  searchIcons(query: string, options?: IconSearchOptions): Promise<readonly IconHit[]>;
  getIconSvg(id: string, options?: SvgOptions): Promise<string | null>;
}

/**
 * An `IconSource` plus a synchronous read of SVGs it has already loaded (lets grid cells paint without a flash), and
 * per-set loading: a set's data is fetched by the first search or SVG that names it, or by `loadIconSet`.
 */
export interface CachedIconSource extends IconSource {
  peekIconSvg(id: string): string | undefined;
  /** Fetches one set's data (once). Resolves when searches and SVGs for it no longer touch the network. */
  loadIconSet(prefix: string): Promise<void>;
  /** Sets known to be loaded. A new object after each change, for `useSyncExternalStore`. */
  loadedSets(): ReadonlySet<string>;
  subscribeLoadedSets(listener: () => void): () => void;
}

// ---------------------------------------------------------------- naming

/** Lucide names that the regular rules below can't derive (sort icons with two separate digits). */
const KEBAB_EXCEPTIONS: Readonly<Record<string, string>> = {
  ArrowDown01: 'arrow-down-0-1',
  ArrowDown10: 'arrow-down-1-0',
  ArrowUp01: 'arrow-up-0-1',
  ArrowUp10: 'arrow-up-1-0',
};

/**
 * lucide-react's PascalCase export name → the icon's kebab name (as used by lucide and Iconify):
 * `TriangleAlert` → `triangle-alert`, `ArrowDownAZ` → `arrow-down-a-z`, `CalendarX2` → `calendar-x-2`,
 * `Grid2x2Check` → `grid-2x2-check`, `Move3d` → `move-3d`.
 */
export function pascalToKebab(pascal: string): string {
  const exception = KEBAB_EXCEPTIONS[pascal];
  if (exception) return exception;
  return pascal
    .replace(/([a-z])(?=[A-Z])/g, '$1-')
    .replace(/(?<!\d)([a-z])(?=\d)/g, '$1-') // clock10 → clock-10, but keep 2x2 together
    .replace(/([A-Z])(?=\d)/g, '$1-')
    .replace(/(\d)(?=[A-Z])/g, '$1-')
    .replace(/([A-Z])(?=[A-Z])/g, '$1-')
    .toLowerCase();
}

/** Split `set:name`. Null if the id has no set prefix. */
export function parseIconId(id: string): { set: string; name: string } | null {
  const i = id.indexOf(':');
  if (i <= 0 || i === id.length - 1) return null;
  return { set: id.slice(0, i), name: id.slice(i + 1) };
}

/** Human form of a kebab name: `triangle-alert` → `Triangle alert`. */
export function displayName(name: string): string {
  const words = name.replace(/-/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A set's name without a trailing "Icons": `Tabler Icons` → `Tabler`, `Material Design Icons` → `Material Design`. */
export function plainSetName(name: string): string {
  return name.replace(/\s+icons$/i, '') || name;
}

/** A short label for a set filter: the plain name if it is one word, else the full name's initials (`MDI`). */
export function shortSetName(name: string): string {
  const plain = plainSetName(name);
  if (!plain.includes(' ')) return plain;
  return name
    .split(/\s+/)
    .map((w) => w.charAt(0).toUpperCase())
    .join('');
}

// ---------------------------------------------------------------- ranking

/** Match tiers, best first. */
export const Rank = { exact: 4, prefix: 3, wordPrefix: 2, substring: 1, none: 0 } as const;

/** Lowercase, trim, drop a `set:` prefix, and join words with `-` so `arrow down` matches `arrow-down`. */
export function normalizeQuery(query: string): string {
  const q = query.trim().toLowerCase();
  const colon = q.indexOf(':');
  return (colon >= 0 ? q.slice(colon + 1) : q)
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

/** How well a kebab `name` matches a normalized query: exact > prefix > word-prefix > substring > none. */
export function matchRank(name: string, query: string): number {
  if (!query) return Rank.none;
  if (name === query) return Rank.exact;
  if (name.startsWith(query)) return Rank.prefix;
  if (name.includes(`-${query}`)) return Rank.wordPrefix;
  const tokens = query.split('-');
  const words = name.split('-');
  if (tokens.length > 1 && tokens.every((t) => words.some((w) => w.startsWith(t)))) return Rank.wordPrefix;
  if (name.includes(query) || name.replace(/-/g, '').includes(query.replace(/-/g, ''))) return Rank.substring;
  if (tokens.length > 1 && tokens.every((t) => name.includes(t))) return Rank.substring;
  return Rank.none;
}

export interface RankEntry {
  readonly name: string;
  /** Other names the icon answers to (lucide's renamed icons, Iconify aliases). A name match wins a tie. */
  readonly aliases?: readonly string[];
}

/** Entries that match `query`, best first; ties go to the shorter, then alphabetically earlier, name. */
export function rankIcons<T extends RankEntry>(entries: readonly T[], query: string, limit = Number.POSITIVE_INFINITY): T[] {
  const q = normalizeQuery(query);
  if (!q) return [];
  const scored: { entry: T; score: number }[] = [];
  for (const entry of entries) {
    // name hits score 2 per tier, alias-only hits 1 less, so a name match beats an alias match of the same tier
    let score = matchRank(entry.name, q) * 2;
    for (const alias of entry.aliases ?? []) score = Math.max(score, matchRank(alias, q) * 2 - 1);
    if (score > 0) scored.push({ entry, score });
  }
  scored.sort(
    (a, b) => b.score - a.score || a.entry.name.length - b.entry.name.length || a.entry.name.localeCompare(b.entry.name),
  );
  return scored.slice(0, limit).map((x) => x.entry);
}

// ---------------------------------------------------------------- source with fallback

/**
 * Wrap `primary` so any throw switches every later call to the fallback (loaded once, on first need). SVGs are
 * cached per id and stroke width.
 */
export function createIconSource(primary: IconSource, loadFallback: () => Promise<IconSource>): CachedIconSource {
  let active: Promise<IconSource> | null = null;
  let fallback: Promise<IconSource> | null = null;
  const svgCache = new Map<string, string | null>();

  const useFallback = () => {
    fallback ??= loadFallback();
    active = fallback;
    return fallback;
  };

  async function run<R>(call: (source: IconSource) => Promise<R>): Promise<R> {
    if (active) return call(await active);
    try {
      const result = await call(primary);
      active ??= Promise.resolve(primary);
      return result;
    } catch {
      return call(await useFallback());
    }
  }

  const key = (id: string, options?: SvgOptions) => `${id}|${options?.strokeWidth ?? ''}`;

  let loaded: ReadonlySet<string> = new Set();
  const listeners = new Set<() => void>();
  const setLoads = new Map<string, Promise<void>>();
  const markLoaded = (prefixes: readonly string[]) => {
    const added = prefixes.filter((p) => !loaded.has(p));
    if (added.length === 0) return;
    loaded = new Set([...loaded, ...added]);
    for (const listener of listeners) listener();
  };

  const source: CachedIconSource = {
    listIconSets: () => run((s) => s.listIconSets()),
    async searchIcons(query, options) {
      const hits = await run((s) => s.searchIcons(query, options));
      if (options?.sets) markLoaded(options.sets);
      return hits;
    },
    async getIconSvg(id, options) {
      const k = key(id, options);
      const hit = svgCache.get(k);
      if (hit !== undefined) return hit;
      const svg = await run((s) => s.getIconSvg(id, options));
      svgCache.set(k, svg);
      const set = parseIconId(id)?.set;
      if (set) markLoaded([set]);
      return svg;
    },
    peekIconSvg: (id) => svgCache.get(key(id)) ?? undefined,
    loadIconSet(prefix) {
      let load = setLoads.get(prefix);
      if (!load) {
        load = source.searchIcons('', { sets: [prefix], limit: 1 }).then(() => undefined);
        load.catch(() => setLoads.delete(prefix));
        setLoads.set(prefix, load);
      }
      return load;
    },
    loadedSets: () => loaded,
    subscribeLoadedSets(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return source;
}

const coreSource: IconSource = { listIconSets, searchIcons, getIconSvg };

/** The app's icon source: core first, lucide-react fallback. */
export const iconSource: CachedIconSource = createIconSource(coreSource, () =>
  import('./lucideSource').then((m) => m.lucideSource),
);

/** `data:` URI for SVG markup (for `<img>` and CSS masks; never inlined as HTML). */
export function svgDataUri(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
