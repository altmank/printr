/**
 * Builds the bundled library from raw JSON modules (path → parsed JSON). Pure, so it is unit-tested without Vite.
 * Invalid files are skipped with a console warning; a missing index is derived from the files.
 */
import {
  parseComponent, parseLayout, parseLibraryIndex, parseTemplate,
  type Component, type Layout, type LibraryIndex, type MediaSpec, type RegistryEntry, type Template,
} from '@p1l/core';

export interface CatalogCategory {
  readonly id: string;
  readonly name: string;
  readonly icon?: string;
  readonly description?: string;
}

export interface CatalogEntry {
  readonly id: string;
  readonly name: string;
  readonly category?: string;
  readonly tags: readonly string[];
  readonly description?: string;
  /** The template's media spec (preset key or custom mm). Use `labelDims(entry.media)` for dots and label. */
  readonly media: MediaSpec;
  /** Size key for filtering: preset key, or `<w>x<l>` for custom mm sizes. */
  readonly sizeKey: string;
  readonly featured: boolean;
  readonly order: number;
  readonly template: Template;
  /** Set for templates synced from a registry: where it came from (shown as a quiet "from …" line). */
  readonly source?: { readonly id: string; readonly name: string };
}

export interface Catalog {
  readonly name: string;
  readonly categories: readonly CatalogCategory[];
  /** Templates in display order (featured first, then `order`, then name). */
  readonly templates: readonly CatalogEntry[];
  readonly components: ReadonlyMap<string, Component>;
  readonly layouts: ReadonlyMap<string, Layout>;
  /** True when no real library content was found and the built-in samples are shown instead. */
  readonly usingSamples: boolean;
}

type Warn = (msg: string) => void;

function titleCase(id: string): string {
  return id.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function kindOf(json: unknown): string | undefined {
  return typeof json === 'object' && json !== null && 'schema' in json && typeof json.schema === 'string' ? json.schema : undefined;
}

/** `modules`: path (any prefix) → JSON. `root`: the prefix that maps to the library root, for index paths. */
export function buildCatalog(modules: Readonly<Record<string, unknown>>, root: string, warn: Warn = console.warn): Omit<Catalog, 'usingSamples'> {
  const layouts = new Map<string, Layout>();
  const components = new Map<string, Component>();
  const rawTemplates: { path: string; json: unknown }[] = [];
  let index: LibraryIndex | undefined;

  for (const [path, json] of Object.entries(modules)) {
    const kind = kindOf(json);
    if (kind === 'p1l-library/1') {
      const r = parseLibraryIndex(json);
      if (r.ok) index = r.value;
      else warn(`[library] invalid index ${path}: ${r.issues.map((i) => `${i.path} ${i.message}`).join('; ')}`);
    } else if (kind === 'p1l-layout/1') {
      const r = parseLayout(json);
      if (r.ok) layouts.set(r.value.id, r.value);
      else warn(`[library] skipped layout ${path}: ${r.issues[0]?.message ?? 'invalid'}`);
    } else if (kind === 'p1l-component/1') {
      rawTemplates.push({ path, json }); // parsed below, after layouts, in a second pass
    } else if (kind === 'p1l-template/1') {
      rawTemplates.push({ path, json });
    }
    // Other JSON (icon metadata, fixtures) is not library content.
  }

  // Components first (templates may reference them), then templates (validated against layouts and components).
  const opts = { getLayout: (id: string) => layouts.get(id), getComponent: (id: string) => components.get(id) };
  for (const { path, json } of rawTemplates) {
    if (kindOf(json) !== 'p1l-component/1') continue;
    const r = parseComponent(json, opts);
    if (r.ok) components.set(r.value.id, r.value);
    else warn(`[library] skipped component ${path}: ${r.issues[0]?.message ?? 'invalid'}`);
  }
  const templates = new Map<string, { t: Template; path: string }>();
  for (const { path, json } of rawTemplates) {
    if (kindOf(json) !== 'p1l-template/1') continue;
    const r = parseTemplate(json, opts);
    if (r.ok) templates.set(r.value.id, { t: r.value, path });
    else warn(`[library] skipped template ${path}: ${r.issues.filter((i) => i.severity === 'error').map((i) => `${i.path} ${i.message}`).join('; ')}`);
  }

  const relPath = (p: string) => (p.startsWith(root) ? p.slice(root.length) : p).replace(/^\/+/, '');
  const byPath = new Map([...templates.values()].map((v) => [relPath(v.path), v.t]));

  const entries: CatalogEntry[] = [];
  const seen = new Set<string>();
  const entryOf = (t: Template, e?: LibraryIndex['templates'][number]): CatalogEntry => ({
    id: t.id,
    name: e?.name ?? t.name,
    ...(e?.category ?? t.category ? { category: e?.category ?? t.category } : {}),
    tags: e?.tags ?? t.tags ?? [],
    ...(e?.description ?? t.description ? { description: e?.description ?? t.description } : {}),
    media: t.media,
    sizeKey: t.media.size ?? `${t.media.widthMm ?? 0}x${t.media.lengthMm ?? 0}`,
    featured: e?.featured ?? false,
    order: e?.order ?? Number.MAX_SAFE_INTEGER,
    template: t,
  });
  for (const e of index?.templates ?? []) {
    const t = byPath.get(e.path.replace(/^\.?\//, '')) ?? templates.get(e.id)?.t;
    if (!t) {
      warn(`[library] index lists ${e.id} (${e.path}) but no valid template was found`);
      continue;
    }
    entries.push(entryOf(t, e));
    seen.add(t.id);
  }
  // Templates not in the index still show (content may be ahead of the index).
  for (const { t } of templates.values()) if (!seen.has(t.id)) entries.push(entryOf(t));

  entries.sort((a, b) => Number(b.featured) - Number(a.featured) || a.order - b.order || a.name.localeCompare(b.name));

  const catIds = new Set(entries.map((e) => e.category).filter((c): c is string => !!c));
  const categories: CatalogCategory[] = [];
  for (const c of [...(index?.categories ?? [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))) {
    if (!catIds.has(c.id)) continue;
    categories.push({ id: c.id, name: c.name, ...(c.icon ? { icon: c.icon } : {}), ...(c.description ? { description: c.description } : {}) });
    catIds.delete(c.id);
  }
  for (const id of [...catIds].sort()) categories.push({ id, name: titleCase(id) });

  return { name: index?.name ?? 'Library', categories, templates: entries, components, layouts };
}

/** The part of core's `RegistryLibrary` the catalog reads (templates arrive already parsed by core's sync). */
export interface RegistryInput {
  readonly categories: readonly { readonly id: string; readonly name: string; readonly icon?: string | undefined; readonly order?: number | undefined }[];
  readonly entries: readonly { readonly source: string; readonly entry: RegistryEntry }[];
  getTemplate(id: string): Template | undefined;
}

/**
 * Bundled catalog plus registry templates. Bundled ids win; registry entries fill the rest (in index order, using
 * the entry's title, tags, featured and order), each tagged with its source. Registry categories fill in names for
 * categories the bundled library doesn't have.
 */
export function mergeRegistry(base: Catalog, reg: RegistryInput | null, sourceName: (id: string) => string): Catalog {
  if (!reg) return base;
  const taken = new Set(base.templates.map((e) => e.id));
  const added: CatalogEntry[] = [];
  for (const { source, entry: e } of reg.entries) {
    if (e.kind !== 'template' || !e.id || taken.has(e.id)) continue;
    const t = reg.getTemplate(e.id);
    if (!t) continue;
    taken.add(t.id);
    const category = e.category ?? t.category;
    const description = e.description ?? t.description;
    added.push({
      id: t.id,
      name: e.title ?? t.name,
      ...(category ? { category } : {}),
      tags: e.tags ?? t.tags ?? [],
      ...(description ? { description } : {}),
      media: t.media,
      sizeKey: t.media.size ?? `${t.media.widthMm ?? 0}x${t.media.lengthMm ?? 0}`,
      featured: false, // the bundled Popular row stays curated; synced templates live in their categories
      order: e.order ?? Number.MAX_SAFE_INTEGER,
      template: t,
      source: { id: source, name: sourceName(source) },
    });
  }
  if (added.length === 0) return base;
  added.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
  const known = new Set(base.categories.map((c) => c.id));
  const used = new Set(added.map((e) => e.category).filter((c): c is string => !!c && !known.has(c)));
  const regCats = [...reg.categories].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const extra: CatalogCategory[] = [];
  for (const c of regCats) {
    if (!used.delete(c.id)) continue;
    extra.push({ id: c.id, name: c.name, ...(c.icon ? { icon: c.icon } : {}) });
  }
  for (const id of [...used].sort()) extra.push({ id, name: titleCase(id) });
  return { ...base, templates: [...base.templates, ...added], categories: [...base.categories, ...extra] };
}
