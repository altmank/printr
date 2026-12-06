/**
 * The bundled label library (`library/` at the repo root), read straight from disk on every call so an agent sees
 * Content's latest files. Documents are classified by their `schema` field; `library/index.json` (when present)
 * only adds ordering.
 */
import { readdir, readFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import type { Component, Layout, Template } from '../../core/src/schema/template.ts';

export interface LibraryDoc<T> {
  readonly doc: T;
  /** Path relative to the library root, forward slashes. */
  readonly path: string;
}

export interface BundledLibrary {
  readonly templates: readonly LibraryDoc<Template>[];
  readonly components: readonly LibraryDoc<Component>[];
  readonly layouts: readonly LibraryDoc<Layout>[];
  /** Files that look like library documents but don't parse as JSON, with the reason. */
  readonly broken: readonly { readonly path: string; readonly error: string }[];
}

const SKIP_DIRS = new Set(['node_modules', '.git', 'assets', 'thumbnails']);

async function walk(dir: string, out: string[]): Promise<void> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name) && !e.name.startsWith('.')) await walk(p, out);
    } else if (e.name.endsWith('.json') && e.name !== 'index.json' && !e.name.endsWith('.schema.json')) {
      out.push(p);
    }
  }
}

export async function loadLibrary(root: string): Promise<BundledLibrary> {
  const files: string[] = [];
  await walk(root, files);
  const lib = { templates: [] as LibraryDoc<Template>[], components: [] as LibraryDoc<Component>[], layouts: [] as LibraryDoc<Layout>[], broken: [] as { path: string; error: string }[] };
  for (const file of files.sort()) {
    const path = relative(root, file).split(sep).join('/');
    let v: unknown;
    try {
      v = JSON.parse(await readFile(file, 'utf8'));
    } catch (e) {
      lib.broken.push({ path, error: (e as Error).message });
      continue;
    }
    const schema = (v as { schema?: unknown } | null)?.schema;
    if (schema === 'p1l-template/1') lib.templates.push({ doc: v as Template, path });
    else if (schema === 'p1l-component/1') lib.components.push({ doc: v as Component, path });
    else if (schema === 'p1l-layout/1') lib.layouts.push({ doc: v as Layout, path });
  }
  return lib;
}

/** Case-insensitive match of every query word against name, id, category, tags and description. */
export function matches(doc: { id: string; name: string; category?: string; tags?: readonly string[]; description?: string }, query: string | undefined): boolean {
  if (!query?.trim()) return true;
  const hay = [doc.id, doc.name, doc.category ?? '', ...(doc.tags ?? []), doc.description ?? ''].join(' ').toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
}
