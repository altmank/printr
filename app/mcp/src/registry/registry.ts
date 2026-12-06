/**
 * The public template registry (docs/registry.md, `p1l-registry/1`): reading its index over HTTPS, and preparing a
 * template for publishing with core's rules (`preparePublish`) plus core's `registry build` in the clone.
 */
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { BundledLibrary } from '../library.ts';
import type { Issue } from '../../../core/src/schema/validate.ts';
import type { Template } from '../../../core/src/schema/template.ts';
import { AgentError, ErrorCode } from '../shared/protocol.ts';
import { REGISTRY_BRANCH, REGISTRY_REPO } from './git.ts';

export const REGISTRY_BASE_URL = process.env.PRINTR_REGISTRY_URL ?? `https://raw.githubusercontent.com/${REGISTRY_REPO}/${REGISTRY_BRANCH}/`;

export interface RegistryEntry {
  readonly kind: 'template' | 'component' | 'layout' | 'asset';
  readonly id?: string;
  readonly path: string;
  readonly sha256: string;
  readonly version?: string;
  readonly title?: string;
  readonly category?: string;
  readonly tags?: readonly string[];
  readonly sizes?: readonly string[];
  readonly description?: string;
  readonly featured?: boolean;
}

export interface RegistryIndex {
  readonly schema: 'p1l-registry/1';
  readonly name?: string;
  readonly generated?: string;
  readonly categories: readonly { id: string; name: string }[];
  readonly entries: readonly RegistryEntry[];
}

const CACHE_MS = 60_000;
let cached: { at: number; index: RegistryIndex | null } | undefined;

async function get(path: string): Promise<Response> {
  const res = await fetch(new URL(path, REGISTRY_BASE_URL), { signal: AbortSignal.timeout(10_000), cache: 'no-store' });
  return res;
}

/** The registry index, or null while the registry has none yet. Cached for a minute. */
export async function fetchIndex(fresh = false): Promise<RegistryIndex | null> {
  if (!fresh && cached && Date.now() - cached.at < CACHE_MS) return cached.index;
  let res: Response;
  try {
    res = await get('index.json');
  } catch (e) {
    throw new AgentError(ErrorCode.Unsupported, `can't reach the registry at ${REGISTRY_BASE_URL}: ${(e as Error).message}`);
  }
  if (res.status === 404) {
    cached = { at: Date.now(), index: null };
    return null;
  }
  if (!res.ok) throw new AgentError(ErrorCode.Unsupported, `registry index: HTTP ${res.status}`);
  const index = (await res.json()) as RegistryIndex;
  if (index.schema !== 'p1l-registry/1') throw new AgentError(ErrorCode.Unsupported, `registry index has unknown schema "${String(index.schema)}"`);
  cached = { at: Date.now(), index };
  return index;
}

/** A registry template by id (`kitchen/jar`), checked against its index hash. */
export async function fetchRegistryTemplate(id: string): Promise<{ template: Template; entry: RegistryEntry }> {
  const index = await fetchIndex();
  const entry = index?.entries.find((e) => e.kind === 'template' && e.id === id);
  if (!entry) throw new AgentError(ErrorCode.NotFound, `the registry has no template "${id}". Use list_registry.`);
  const res = await get(entry.path);
  if (!res.ok) throw new AgentError(ErrorCode.Unsupported, `registry ${entry.path}: HTTP ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (sha256(bytes) !== entry.sha256) {
    throw new AgentError(ErrorCode.Unsupported, `registry ${entry.path} doesn't match its index hash (the registry is mid-update; try again shortly)`);
  }
  return { template: JSON.parse(new TextDecoder().decode(bytes)) as Template, entry };
}

export function sha256(data: Uint8Array | string): string {
  return createHash('sha256').update(data).digest('hex');
}

export function registryMatches(e: RegistryEntry, query?: string, category?: string): boolean {
  if (category && e.category !== category) return false;
  if (!query) return true;
  const hay = [e.id, e.title, e.description, e.category, ...(e.tags ?? [])].filter(Boolean).join(' ').toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
}

// ── Publishing ───────────────────────────────────────────────────────────────────────────────────────────

type PreparePublish = (
  doc: unknown,
  options: { meta?: Record<string, unknown>; getLayout?: (id: string) => unknown; getComponent?: (id: string) => unknown },
) => { ok: boolean; value?: Template; issues: readonly Issue[] };

/** Core's `preparePublish`, loaded on use so the server runs before core ships it. */
async function corePreparePublish(): Promise<PreparePublish> {
  const core = (await import('../../../core/src/index.ts')) as Record<string, unknown>;
  const fn = core.preparePublish;
  if (typeof fn !== 'function') throw new AgentError(ErrorCode.Unsupported, "publishing needs core's preparePublish, which hasn't landed yet");
  return fn as PreparePublish;
}

export interface PublishPlan {
  readonly template: Template;
  readonly id: string;
  readonly path: string;
  readonly json: string;
  readonly token: string;
  readonly issues: readonly Issue[];
  /** The registry already has this id: this publish updates it. */
  readonly existing?: RegistryEntry;
  readonly stripped: readonly string[];
  /** Library files the template needs that the registry doesn't have yet (it must be self-contained). */
  readonly dependencies: readonly { path: string; content: string | Uint8Array }[];
  /** Dependencies the registry already has with different content: the registry's copy is kept. */
  readonly keptRegistryCopies: readonly string[];
}

const SLUG = /^[a-z0-9][a-z0-9-]*$/;

function nextVersion(v: string | undefined): string {
  if (v === undefined) return '1';
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? String(n + 1) : `${v}.1`;
}

/** What preparePublish removed, for the confirmation preview. */
function strippedSummary(before: Template, after: Template): string[] {
  const out: string[] = [];
  if (before.samples?.length && !after.samples?.length) out.push(`${before.samples.length} sample(s)`);
  const afterFields = new Map((after.fields ?? []).map((f) => [f.id, f]));
  for (const f of before.fields ?? []) {
    const a = afterFields.get(f.id) as { default?: unknown } | undefined;
    const b = f as { default?: unknown };
    if (b.default !== undefined && a?.default === undefined) out.push(`default of field "${f.id}" (${JSON.stringify(b.default)})`);
  }
  return out;
}

/**
 * Turn a template into the exact registry file: id `<category>/<slug>`, meta (author, CC0, version), then core's
 * preparePublish (strips filled values, refuses personal data, validates). The token pins the confirmed content.
 */
export async function planPublish(
  input: Template,
  opts: { category: string; slug: string; author: string; version?: string; library: BundledLibrary; libraryRoot: string },
): Promise<PublishPlan> {
  if (!SLUG.test(opts.slug)) throw new AgentError(ErrorCode.InvalidParams, `slug must be lower-case words with dashes, e.g. "spice-jar"; got "${opts.slug}"`);
  if (!SLUG.test(opts.category)) throw new AgentError(ErrorCode.InvalidParams, `bad category "${opts.category}"`);
  const index = await fetchIndex(true);
  const categories = index?.categories.length ? index.categories : await fetchCategories();
  if (categories.length && !categories.some((c) => c.id === opts.category)) {
    throw new AgentError(ErrorCode.InvalidParams, `unknown category "${opts.category}". Registry categories: ${categories.map((c) => c.id).join(', ')}`);
  }
  const id = `${opts.category}/${opts.slug}`;
  const existing = index?.entries.find((e) => e.kind === 'template' && e.id === id);
  const meta = { ...((input as { meta?: Record<string, unknown> }).meta ?? {}) };
  const doc = {
    ...input,
    id,
    category: opts.category,
    meta: { ...meta, author: opts.author, license: 'CC0-1.0', version: opts.version ?? nextVersion(existing?.version) },
  };
  const lib = opts.library;
  const r = (await corePreparePublish())(doc, {
    meta: doc.meta,
    getLayout: (lid) => lib.layouts.find((l) => l.doc.id === lid)?.doc,
    getComponent: (cid) => lib.components.find((c) => c.doc.id === cid)?.doc,
  });
  if (!r.ok || !r.value) {
    const errors = r.issues.filter((i) => i.severity === 'error');
    throw new AgentError(ErrorCode.InvalidTemplate, `can't publish: ${errors.length} problem(s):\n${r.issues.map((i) => `- ${i.severity === 'error' ? 'ERROR' : 'warning'} ${i.path || '(template)'}: ${i.message}`).join('\n')}`, r.issues);
  }
  const json = `${JSON.stringify(r.value, null, 2)}\n`;
  const { dependencies, keptRegistryCopies } = await collectDependencies(r.value, lib, opts.libraryRoot, index);
  return {
    dependencies, keptRegistryCopies,
    template: r.value, id, path: `templates/${id}.json`, json, token: sha256(json).slice(0, 12), issues: r.issues,
    stripped: strippedSummary(doc as Template, r.value),
    ...(existing ? { existing } : {}),
  };
}

/** The registry's categories from its hand-edited `registry.json` (used before any index exists). */
async function fetchCategories(): Promise<readonly { id: string; name: string }[]> {
  try {
    const res = await get('registry.json');
    if (!res.ok) return [];
    return ((await res.json()) as { categories?: { id: string; name: string }[] }).categories ?? [];
  } catch {
    return [];
  }
}

/** Ids and asset paths a document refers to: its layout, component instances (anywhere), and library images. */
function refsOf(doc: unknown, out: { layouts: Set<string>; components: Set<string>; assets: Set<string> }): void {
  const visit = (v: unknown): void => {
    if (Array.isArray(v)) return v.forEach(visit);
    if (!v || typeof v !== 'object') return;
    const o = v as Record<string, unknown>;
    if (o.type === 'component' && typeof o.ref === 'string') out.components.add(o.ref);
    if (o.type === 'image' && typeof o.src === 'string' && !o.src.startsWith('data:')) out.assets.add(o.src);
    Object.values(o).forEach(visit);
  };
  const layout = (doc as { layout?: unknown }).layout;
  if (typeof layout === 'string') out.layouts.add(layout);
  visit((doc as { elements?: unknown }).elements);
}

/**
 * Library files the published template depends on (layout, components (transitively), image assets) that the
 * registry lacks. Registry copies are never overwritten; a differing one is reported and kept.
 */
async function collectDependencies(template: Template, lib: BundledLibrary, libraryRoot: string, index: RegistryIndex | null) {
  const refs = { layouts: new Set<string>(), components: new Set<string>(), assets: new Set<string>() };
  refsOf(template, refs);
  const seen = new Set<string>();
  const files: { path: string; content: string | Uint8Array }[] = [];
  const kept: string[] = [];
  const queue = [...refs.components];
  for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
    if (seen.has(id)) continue;
    seen.add(id);
    const c = lib.components.find((x) => x.doc.id === id);
    if (!c) continue; // preparePublish already reported unknown refs
    const sub = { layouts: refs.layouts, components: new Set<string>(), assets: refs.assets };
    refsOf(c.doc, sub);
    queue.push(...sub.components);
  }
  const wanted = [
    ...[...refs.layouts].map((id) => lib.layouts.find((l) => l.doc.id === id)?.path),
    ...[...seen].map((id) => lib.components.find((c) => c.doc.id === id)?.path),
    ...refs.assets,
  ].filter((p): p is string => !!p);
  for (const path of wanted) {
    const bytes = new Uint8Array(await readFile(join(libraryRoot, path)).catch(() => {
      throw new AgentError(ErrorCode.NotFound, `the template uses ${path}, which isn't in library/`);
    }));
    const have = index?.entries.find((e) => e.path === path);
    if (have) {
      if (have.sha256 !== sha256(bytes)) kept.push(path);
      continue;
    }
    files.push({ path, content: path.endsWith('.json') ? new TextDecoder().decode(bytes) : bytes });
  }
  return { dependencies: files, keptRegistryCopies: kept };
}

/** Runs core's `registry build` on the clone: validates, renders previews, writes index.json. */
export function registryBuild(repoRoot: string): (cloneDir: string) => Promise<void> {
  return (cloneDir) =>
    new Promise((resolvePromise, reject) => {
      const cli = join(repoRoot, 'app', 'core', 'src', 'node', 'registry-build.ts');
      execFile(process.execPath, [cli, 'build', cloneDir], { cwd: join(repoRoot, 'app', 'core'), windowsHide: true, timeout: 120_000 }, (err, _out, stderr) => {
        if (err) reject(new AgentError(ErrorCode.InvalidTemplate, `registry build failed (nothing was pushed): ${(stderr || err.message).trim().split('\n').slice(-8).join('\n')}`));
        else resolvePromise();
      });
    });
}
