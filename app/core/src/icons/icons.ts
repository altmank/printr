/**
 * Icon library: Iconify JSON sets bundled with the app (permissive licences only).
 * Sets: `lucide` (ISC), `tabler` (MIT) — stroke icons with a stroke-width override; `mdi` (Apache-2.0) — filled.
 * Each set's JSON loads lazily on first use (separate chunks in Vite; mdi is ~3 MB, tabler ~2 MB, lucide ~0.7 MB).
 */
import { getIconData } from '@iconify/utils/lib/icon-set/get-icon';
import { iconToSVG } from '@iconify/utils/lib/svg/build';
import { iconToHTML } from '@iconify/utils/lib/svg/html';

export interface IconSetInfo {
  readonly prefix: string;
  readonly name: string;
  readonly license: string;
  /** Stroke icons accept `strokeWidth`. */
  readonly stroke: boolean;
  readonly count: number;
}

export interface IconHit {
  /** `set:name`, ready for an icon element. */
  readonly id: string;
  readonly set: string;
  readonly name: string;
}

export interface IconSearchOptions {
  sets?: readonly string[];
  /** Default 60. */
  limit?: number;
}

/** The parts of an Iconify JSON set we use. */
interface Json {
  prefix: string;
  icons: Record<string, { body: string; hidden?: boolean }>;
  aliases?: Record<string, { parent: string; hidden?: boolean }>;
}
interface Info {
  name: string;
  total?: number;
  license: { title: string; spdx?: string };
}

/** The JSON files of an icon set package `@iconify-json/<set>`. */
export type IconJsonFile = 'icons' | 'info' | 'metadata';
/** Loads one icon set JSON file (parsed). Swap it with `setIconJsonLoader` where bundler JSON imports don't exist. */
export type IconJsonLoader = (set: string, file: IconJsonFile) => Promise<unknown>;

interface SetDef {
  readonly stroke: boolean;
  readonly files: Partial<Record<IconJsonFile, () => Promise<{ default: unknown }>>>;
}

// Bundler (Vite) path: plain JSON imports with literal specifiers, so each set becomes its own lazy chunk.
// Node has no bundler JSON imports; `@p1l/core/node` installs a loader that reads the files from node_modules.
const SETS: Record<string, SetDef> = {
  lucide: {
    stroke: true,
    files: { icons: () => import('@iconify-json/lucide/icons.json'), info: () => import('@iconify-json/lucide/info.json') },
  },
  tabler: {
    stroke: true,
    files: { icons: () => import('@iconify-json/tabler/icons.json'), info: () => import('@iconify-json/tabler/info.json') },
  },
  mdi: {
    stroke: false,
    files: {
      icons: () => import('@iconify-json/mdi/icons.json'),
      info: () => import('@iconify-json/mdi/info.json'),
      metadata: () => import('@iconify-json/mdi/metadata.json'),
    },
  },
};

const bundlerLoader: IconJsonLoader = async (set, file) => {
  const load = SETS[set]?.files[file];
  return load ? (await load()).default : undefined;
};
let loadJson: IconJsonLoader = bundlerLoader;

/** Replace how icon set JSON is loaded (and drop loaded sets). `@p1l/core/node` calls this for Node. */
export function setIconJsonLoader(loader: IconJsonLoader): void {
  loadJson = loader;
  loaded.clear();
}

const SET_ORDER = Object.keys(SETS);

/** Label-friendly icons for an empty search, by Lucide name (aliases in the other sets resolve the rest). */
const POPULAR = [
  'house', 'wrench', 'hammer', 'flame', 'zap', 'droplet', 'thermometer', 'snowflake', 'triangle-alert', 'info',
  'check', 'x', 'trash-2', 'recycle', 'box', 'package', 'tag', 'calendar', 'clock', 'phone', 'mail', 'map-pin',
  'wifi', 'lightbulb', 'plug', 'battery', 'key', 'lock', 'cable', 'server', 'printer', 'cpu', 'leaf', 'sprout',
  'apple', 'coffee', 'utensils', 'chef-hat', 'baby', 'dog', 'cat', 'heart', 'star', 'gift', 'book', 'folder',
  'pill', 'shirt', 'car', 'bike', 'arrow-right', 'arrow-up', 'arrow-down', 'arrow-left', 'qr-code', 'scissors',
];

interface Entry {
  /** Name searched (an icon name or an alias name). */
  readonly key: string;
  readonly words: readonly string[];
  /** Canonical icon name the hit points at. */
  readonly target: string;
}

interface LoadedSet {
  readonly json: Json;
  readonly entries: readonly Entry[];
  /** Icon name → category words (mdi only). */
  readonly tags: ReadonlyMap<string, readonly string[]>;
}

const loaded = new Map<string, Promise<LoadedSet>>();

function loadSet(prefix: string): Promise<LoadedSet> | undefined {
  const def = SETS[prefix];
  if (!def) return undefined;
  let p = loaded.get(prefix);
  if (!p) {
    p = (async () => {
      const [icons, meta] = await Promise.all([loadJson(prefix, 'icons'), def.files.metadata ? loadJson(prefix, 'metadata') : undefined]);
      const json = icons as Json;
      const cats = (meta as { categories?: Record<string, string[]> } | undefined)?.categories;
      const entries: Entry[] = [];
      for (const [name, icon] of Object.entries(json.icons)) if (!icon.hidden) entries.push({ key: name, words: name.split('-'), target: name });
      for (const name of Object.keys(json.aliases ?? {})) {
        const target = aliasTarget(json, name);
        if (target && !json.aliases![name]!.hidden) entries.push({ key: name, words: name.split('-'), target });
      }
      const tags = new Map<string, string[]>();
      for (const [cat, names] of Object.entries(cats ?? {})) {
        const words = cat.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
        for (const n of names) tags.set(n, [...(tags.get(n) ?? []), ...words]);
      }
      return { json, entries, tags };
    })();
    p.catch(() => loaded.delete(prefix));
    loaded.set(prefix, p);
  }
  return p;
}

/** Follows a pure alias chain (no transforms) to its icon. Null if the alias rotates/flips/crops or is broken. */
function aliasTarget(json: Json, name: string): string | null {
  for (let n = name, depth = 0; depth < 8; depth++) {
    if (json.icons[n]) return n;
    const a = json.aliases?.[n];
    if (!a || Object.keys(a).some((k) => k !== 'parent' && k !== 'hidden')) return null;
    n = a.parent;
  }
  return null;
}

function splitId(id: string): [string, string] | null {
  const i = id.indexOf(':');
  return i > 0 ? [id.slice(0, i), id.slice(i + 1)] : null;
}

export async function listIconSets(): Promise<readonly IconSetInfo[]> {
  return Promise.all(SET_ORDER.map(async (prefix) => {
    const def = SETS[prefix]!;
    const info = (await loadJson(prefix, 'info')) as Info;
    return { prefix, name: info.name, license: info.license.spdx ?? info.license.title, stroke: def.stroke, count: info.total ?? 0 };
  }));
}

/** Canonical `set:name` for an icon id or alias (`lucide:home` → `lucide:house`). Null if unknown. */
export async function resolveIconId(id: string): Promise<string | null> {
  const parts = splitId(id);
  const set = parts && (await loadSet(parts[0]));
  if (!parts || !set) return null;
  const target = aliasTarget(set.json, parts[1]);
  if (target) return `${parts[0]}:${target}`;
  return getIconData(set.json, parts[1]) ? id : null; // alias with a transform: a valid icon of its own
}

/** Ranked search over names, aliases and tags. Empty query lists popular icons. */
export async function searchIcons(query: string, options: IconSearchOptions = {}): Promise<readonly IconHit[]> {
  const limit = options.limit ?? 60;
  const prefixes = (options.sets ?? SET_ORDER).filter((s) => SETS[s]);
  const sets = await Promise.all(prefixes.map((p) => loadSet(p)!));
  const q = query.trim().toLowerCase().replace(/[\s_]+/g, '-');
  const best = new Map<string, { hit: IconHit; score: number; order: number }>();
  const add = (si: number, name: string, score: number) => {
    const id = `${prefixes[si]}:${name}`;
    const cur = best.get(id);
    if (!cur || score > cur.score) best.set(id, { hit: { id, set: prefixes[si]!, name }, score, order: cur?.order ?? best.size });
  };

  if (!q) {
    for (const p of POPULAR) {
      sets.forEach((s, si) => { const t = aliasTarget(s.json, p); if (t) add(si, t, 0); });
    }
    for (let i = 0; best.size < limit && i < limit; i++) {
      sets.forEach((s, si) => { const e = s.entries[i]; if (e && e.key === e.target) add(si, e.key, -1); });
    }
    return [...best.values()].sort((a, b) => b.score - a.score || a.order - b.order).slice(0, limit).map((v) => v.hit);
  }

  const tokens = q.split('-').filter(Boolean);
  sets.forEach((s, si) => {
    for (const e of s.entries) {
      let score = 0;
      if (e.key === q) score = 100;
      else if (e.key.startsWith(q)) score = e.key[q.length] === '-' ? 85 : 80;
      else if (tokens.every((t) => e.words.some((w) => w.startsWith(t)))) score = tokens.every((t) => e.words.includes(t)) ? 65 : 60;
      else if (e.key.includes(q)) score = 40;
      else if (tokens.every((t) => (s.tags.get(e.target) ?? []).some((w) => w.startsWith(t)))) score = 20;
      if (!score) continue;
      if (e.key !== e.target) score -= 3; // a canonical name beats an alias at the same rank
      add(si, e.target, score - Math.min(10, e.target.length / 8));
    }
  });
  return [...best.values()]
    .sort((a, b) => b.score - a.score || a.hit.name.length - b.hit.name.length || a.order - b.order)
    .slice(0, limit)
    .map((v) => v.hit);
}

export interface IconSvgOptions {
  strokeWidth?: number;
  /** Output size in px (default: the icon's own units, e.g. 24). Aspect ratio is kept from the viewBox. */
  width?: number;
  height?: number;
  /** Ink colour (default `#000`). */
  color?: string;
}

/** SVG markup for an icon (`set:name`), black on transparent, with an optional stroke-width override. Null if unknown. */
export async function getIconSvg(id: string, options: IconSvgOptions = {}): Promise<string | null> {
  const parts = splitId(id);
  const set = parts && (await loadSet(parts[0]));
  const data = set && getIconData(set.json, parts![1]);
  if (!data) return null;
  const svg = iconToSVG(data, { width: options.width ? String(options.width) : 'auto', height: options.height ? String(options.height) : 'auto' });
  let body = svg.body.replace(/currentColor/g, options.color ?? '#000');
  if (options.strokeWidth !== undefined && SETS[parts![0]]!.stroke) {
    body = body.replace(/stroke-width="[^"]*"/g, `stroke-width="${options.strokeWidth}"`);
  }
  return iconToHTML(body, svg.attributes as Record<string, string>);
}
