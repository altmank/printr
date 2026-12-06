/**
 * `registry build <dir>`: validate a registry folder, render previews, write `index.json` (docs/registry.md).
 * Nothing is written unless every file passes.
 *
 *   pnpm --dir app/core registry build ../my-registry
 */
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { z } from 'zod';
import { checkBinaryFile, checkRegistryFile, type RegistryDocument } from '../registry/check.ts';
import { KIND_DIRS, PREVIEW_DIR, documentId, REGISTRY_SCHEMA, RegistryIndex, RegistryPath, sha256Hex, type RegistryEntry, type RegistryFileRef, type RegistryKind } from '../registry/format.ts';
import { REGISTRY_LICENSE } from '../registry/publish.ts';
import { render } from '../render/render.ts';
import type { FieldValue } from '../schema/fields.ts';
import { Layout, LibraryIndex, type Component, type Template } from '../schema/template.ts';
import type { Issue } from '../schema/validate.ts';
import { fileAssetResolver, nodeCanvasFactory, nodeFontResolver } from './index.ts';

/** `registry.json`: the hand-edited part of the index. */
const RegistryConfig = z.strictObject({
  $schema: z.string().optional(),
  name: z.string(),
  categories: LibraryIndex.shape.categories,
  /** Licence per asset path, for assets not made for the registry (default CC0-1.0). */
  licenses: z.record(z.string(), z.string()).optional(),
  /** A user's own registry: samples and field defaults are published as they are (docs/registry.md). */
  keepValues: z.boolean().optional(),
});

/** Fixed date for previews, so they don't change from day to day. */
const PREVIEW_NOW = new Date(2026, 0, 15);

export interface BuildResult {
  index?: RegistryIndex;
  problems: { path: string; issue: Issue }[];
}

function walk(root: string, dir: string): string[] {
  const abs = join(root, dir);
  if (!existsSync(abs)) return [];
  return readdirSync(abs).flatMap((name) => {
    const rel = `${dir}/${name}`;
    return statSync(join(root, rel)).isDirectory() ? walk(root, rel) : [rel];
  });
}

/** Example values for a preview: each text field shows its label, so the thumbnail explains the template. */
function previewValues(t: Template): Record<string, FieldValue> {
  const values: Record<string, FieldValue> = {};
  for (const f of t.fields ?? []) {
    if (f.type === 'text' || f.type === 'multiline') values[f.id] = f.label;
    else if (f.type === 'number') values[f.id] = f.min ?? 1;
    else if (f.type === 'date') values[f.id] = 'today';
  }
  return values;
}

function sizesOf(t: Template): string[] {
  const m = t.media;
  if (m.supports === 'any') return ['any'];
  const native = m.size ?? (m.widthMm && m.lengthMm ? `${m.widthMm}x${m.lengthMm}` : undefined);
  return [...new Set([...(native ? [native] : []), ...(m.supports ?? [])])];
}

async function ref(path: string, bytes: Uint8Array): Promise<RegistryFileRef> {
  return { path, sha256: await sha256Hex(bytes), bytes: bytes.length };
}

export async function buildRegistry(root: string): Promise<BuildResult & { write(): void }> {
  const problems: BuildResult['problems'] = [];
  const problem = (path: string, issue: Issue) => problems.push({ path, issue });
  const error = (path: string, message: string) => problem(path, { path: '', message, severity: 'error' });
  const done = (index?: RegistryIndex, writes: [string, Uint8Array | null][] = []) => ({
    index,
    problems,
    write() {
      for (const [path, bytes] of writes) {
        const abs = join(root, path);
        if (bytes === null) rmSync(abs);
        else {
          mkdirSync(dirname(abs), { recursive: true });
          writeFileSync(abs, bytes);
        }
      }
    },
  });

  let config: z.infer<typeof RegistryConfig>;
  try {
    const r = RegistryConfig.safeParse(JSON.parse(readFileSync(join(root, 'registry.json'), 'utf8')));
    if (!r.success) {
      for (const i of r.error.issues) error('registry.json', `${i.path.join('.')}: ${i.message}`);
      return done();
    }
    config = r.data;
  } catch (e) {
    error('registry.json', (e as Error).message);
    return done();
  }
  const categories = new Set(config.categories.map((c) => c.id));

  const read = (path: string) => new Uint8Array(readFileSync(join(root, path)));
  const entries: RegistryEntry[] = [];
  const docs = new Map<string, RegistryDocument>();
  const assets = new Set<string>();
  const ctx = {
    getComponent: (id: string) => docs.get(`component:${id}`) as Component | undefined,
    getLayout: (id: string) => docs.get(`layout:${id}`) as Layout | undefined,
    assets,
    publish: true,
    keepValues: config.keepValues ?? false,
  };

  for (const path of walk(root, KIND_DIRS.asset)) {
    if (!RegistryPath.safeParse(path).success) {
      error(path, 'path must be lower-case letters, digits, . _ - and /');
      continue;
    }
    const bytes = read(path);
    const issues = checkBinaryFile(path, bytes, false);
    issues.forEach((i) => problem(path, i));
    if (issues.length) continue;
    assets.add(path);
    entries.push({ kind: 'asset', ...(await ref(path, bytes)), license: config.licenses?.[path] ?? REGISTRY_LICENSE });
  }

  const SCHEMAS = { component: 'p1l-component/1', layout: 'p1l-layout/1', template: 'p1l-template/1' } as const;
  const templates: { entry: RegistryEntry; doc: Template }[] = [];
  for (const kind of ['component', 'layout', 'template'] as const satisfies readonly RegistryKind[]) {
    const dir = KIND_DIRS[kind];
    for (const path of walk(root, dir)) {
      if (!path.endsWith('.json') || !RegistryPath.safeParse(path).success) {
        error(path, 'must be a .json file with a lower-case path (letters, digits, . _ - and /)');
        continue;
      }
      const bytes = read(path);
      const id = documentId(kind, path);
      const entry: RegistryEntry = { kind, id, schema: SCHEMAS[kind], ...(await ref(path, bytes)) };
      const r = checkRegistryFile(entry, bytes, ctx);
      r.issues.forEach((i) => problem(path, i));
      if (!r.ok) continue;
      const doc = r.value;
      docs.set(`${kind}:${id}`, doc);
      entry.title = doc.name;
      if (doc.schema !== 'p1l-layout/1') {
        if (doc.description) entry.description = doc.description;
        if (doc.meta?.version) entry.version = doc.meta.version;
        entry.license = doc.meta?.license ?? REGISTRY_LICENSE;
      }
      if (doc.schema === 'p1l-template/1') {
        if (!doc.category || !categories.has(doc.category)) error(path, `category "${doc.category ?? ''}" is not one of registry.json's categories`);
        if (doc.category) entry.category = doc.category;
        if (doc.tags?.length) entry.tags = doc.tags;
        entry.sizes = sizesOf(doc);
        templates.push({ entry, doc });
      }
      entries.push(entry);
    }
  }

  // Previews: rendered for every template, with labels as values and a fixed date.
  const writes: [string, Uint8Array | null][] = [];
  const previews = new Set<string>();
  for (const { entry, doc } of templates) {
    const path = `${PREVIEW_DIR}/${entry.id}.png`;
    try {
      const result = await render(doc, previewValues(doc), {
        canvasFactory: nodeCanvasFactory(),
        fonts: nodeFontResolver,
        assets: fileAssetResolver(root),
        getComponent: ctx.getComponent,
        getLayout: ctx.getLayout,
        resolve: { now: PREVIEW_NOW },
        mode: 'preview',
        scale: 1,
      });
      const png = new Uint8Array((result.canvas as unknown as { toBuffer(mime: 'image/png'): Buffer }).toBuffer('image/png'));
      const issues = checkBinaryFile(path, png, true);
      issues.forEach((i) => problem(path, i));
      if (issues.length) continue;
      entry.thumbnail = await ref(path, png);
      previews.add(path);
      const abs = join(root, path);
      if (!existsSync(abs) || !Buffer.from(readFileSync(abs)).equals(png)) writes.push([path, png]);
    } catch (e) {
      error(path, `preview failed: ${(e as Error).message}`);
    }
  }
  for (const path of walk(root, PREVIEW_DIR)) if (!previews.has(path)) writes.push([path, null]);

  entries.sort((a, b) => a.path.localeCompare(b.path));
  const indexPath = join(root, 'index.json');
  let generated = new Date().toISOString();
  const body = { schema: REGISTRY_SCHEMA, name: config.name, categories: config.categories, entries };
  if (existsSync(indexPath)) {
    try {
      // Raw JSON, not parsed: parsing reorders keys, and the file was written in `body`'s order.
      const { generated: oldGenerated, ...rest } = JSON.parse(readFileSync(indexPath, 'utf8')) as { generated?: unknown };
      if (typeof oldGenerated === 'string' && JSON.stringify(rest) === JSON.stringify(body)) generated = oldGenerated;
    } catch {
      // unreadable old index: replaced
    }
  }
  const index: RegistryIndex = { schema: REGISTRY_SCHEMA, name: config.name, generated, categories: config.categories, entries };
  writes.push(['index.json', new TextEncoder().encode(`${JSON.stringify(index, null, 2)}\n`)]);
  return done(index, writes);
}

async function main(): Promise<void> {
  const [command, dir] = process.argv.slice(2);
  if (command !== 'build' || !dir) {
    process.stderr.write('usage: registry build <dir>\n');
    process.exit(1);
  }
  const root = resolve(process.env.INIT_CWD ?? process.cwd(), dir);
  const result = await buildRegistry(root);
  for (const { path, issue } of result.problems) {
    process.stderr.write(`${relative(process.cwd(), join(root, path))}: ${issue.severity}: ${issue.path ? `${issue.path}: ` : ''}${issue.message}\n`);
  }
  const errors = result.problems.filter((p) => p.issue.severity === 'error').length;
  if (errors || !result.index) {
    process.stderr.write(`${errors} error(s); nothing written\n`);
    process.exit(1);
  }
  result.write();
  const n = (k: RegistryKind) => result.index!.entries.filter((e) => e.kind === k).length;
  process.stdout.write(`index.json: ${n('template')} templates, ${n('component')} components, ${n('layout')} layouts, ${n('asset')} assets\n`);
}

if (import.meta.main) await main();
