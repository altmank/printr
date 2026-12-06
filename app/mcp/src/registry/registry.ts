/**
 * Template registries the user configured (docs/registry.md, `p1l-registry/1`): reading an index over HTTPS, and
 * preparing a template for publishing with core's rules (`preparePublish`) plus core's `registry build` in a clone.
 * There is no built-in registry: every call names its source.
 */
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { BundledLibrary } from '../library.ts';
import type { Issue } from '../../../core/src/schema/validate.ts';
import type { Template } from '../../../core/src/schema/template.ts';
import { AgentError, ErrorCode } from '../shared/protocol.ts';

/** A configured registry (core's RegistrySource, plus where to publish when it isn't derivable from the URL). */
export interface RegistrySource {
  readonly id: string;
  /** Base URL; `index.json` and every path are relative to it. */
  readonly url: string;
  readonly name?: string;
  /** GitHub `owner/name` to publish to. Derived from github.com / raw.githubusercontent.com URLs when absent. */
  readonly repo?: string;
  readonly branch?: string;
  /** The user's own registry: publish straight to its branch and keep defaults and samples. */
  readonly mine?: boolean;
}

const REPO = /^([\w.-]+)\/([\w.-]+)$/;

/**
 * A registry named by the agent: `owner/name` (GitHub), `https://github.com/owner/name[/tree/branch]`, a
 * raw.githubusercontent.com base URL, or any other https base URL (read-only).
 */
export function registryFromArg(arg: string): RegistrySource {
  const a = arg.trim();
  const repo = REPO.exec(a);
  if (repo) return github(repo[1]!, repo[2]!, 'main');
  let u: URL;
  try {
    u = new URL(a);
  } catch {
    throw new AgentError(ErrorCode.InvalidParams, `registry "${arg}" is neither owner/name nor a URL`);
  }
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && /^(localhost|127\.0\.0\.1)$/.test(u.hostname))) {
    throw new AgentError(ErrorCode.InvalidParams, `registry URL must be https: ${arg}`);
  }
  const parts = u.pathname.split('/').filter(Boolean);
  if (u.hostname === 'github.com' && parts.length >= 2) return github(parts[0]!, parts[1]!.replace(/\.git$/, ''), parts[2] === 'tree' && parts[3] ? parts[3] : 'main');
  if (u.hostname === 'raw.githubusercontent.com' && parts.length >= 3) return github(parts[0]!, parts[1]!, parts[2]!);
  const url = u.href.endsWith('/') ? u.href : `${u.href}/`;
  return { id: url, url };
}

function github(owner: string, name: string, branch: string): RegistrySource {
  return { id: `${owner}/${name}`, url: `https://raw.githubusercontent.com/${owner}/${name}/${branch}/`, name: `${owner}/${name}`, repo: `${owner}/${name}`, branch };
}

/** Where to open pull requests for a registry, or null if it isn't on GitHub. */
export function publishTarget(src: RegistrySource): { repo: string; branch: string } | null {
  if (src.repo && REPO.test(src.repo)) return { repo: src.repo, branch: src.branch ?? 'main' };
  try {
    const derived = registryFromArg(src.url);
    return derived.repo ? { repo: derived.repo, branch: derived.branch ?? 'main' } : null;
  } catch {
    return null;
  }
}

export const label = (src: RegistrySource): string => src.name ?? src.repo ?? src.url;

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
const cache = new Map<string, { at: number; index: RegistryIndex | null }>();

async function get(src: RegistrySource, path: string): Promise<Response> {
  return fetch(new URL(path, src.url), { signal: AbortSignal.timeout(10_000), cache: 'no-store' });
}

/** A registry's index, or null while it has none yet. Cached for a minute. */
export async function fetchIndex(src: RegistrySource, fresh = false): Promise<RegistryIndex | null> {
  const hit = cache.get(src.url);
  if (!fresh && hit && Date.now() - hit.at < CACHE_MS) return hit.index;
  let res: Response;
  try {
    res = await get(src, 'index.json');
  } catch (e) {
    throw new AgentError(ErrorCode.Unsupported, `can't reach registry ${label(src)} (${src.url}): ${(e as Error).message}`);
  }
  if (res.status === 404) {
    cache.set(src.url, { at: Date.now(), index: null });
    return null;
  }
  if (!res.ok) throw new AgentError(ErrorCode.Unsupported, `registry ${label(src)} index: HTTP ${res.status}`);
  const index = (await res.json()) as RegistryIndex;
  if (index.schema !== 'p1l-registry/1') throw new AgentError(ErrorCode.Unsupported, `registry ${label(src)} has unknown schema "${String(index.schema)}"`);
  cache.set(src.url, { at: Date.now(), index });
  return index;
}

/** A template by id (`kitchen/jar`) from the first source that has it, checked against its index hash. */
export async function fetchRegistryTemplate(sources: readonly RegistrySource[], id: string): Promise<{ template: Template; entry: RegistryEntry; source: RegistrySource }> {
  let src: RegistrySource | undefined;
  let entry: RegistryEntry | undefined;
  for (const s of sources) {
    entry = (await fetchIndex(s))?.entries.find((e) => e.kind === 'template' && e.id === id);
    if (entry) {
      src = s;
      break;
    }
  }
  if (!src || !entry) throw new AgentError(ErrorCode.NotFound, `no configured registry has template "${id}" (${sources.map(label).join(', ')}). Use list_registry.`);
  const res = await get(src, entry.path);
  if (!res.ok) throw new AgentError(ErrorCode.Unsupported, `registry ${label(src)} ${entry.path}: HTTP ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (sha256(bytes) !== entry.sha256) {
    throw new AgentError(ErrorCode.Unsupported, `registry ${entry.path} doesn't match its index hash (the registry is mid-update; try again shortly)`);
  }
  return { template: JSON.parse(new TextDecoder().decode(bytes)) as Template, entry, source: src };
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
  options: { meta?: Record<string, unknown>; keepValues?: boolean; getLayout?: (id: string) => unknown; getComponent?: (id: string) => unknown },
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
  opts: { source: RegistrySource; category: string; slug: string; author: string; version?: string; library: BundledLibrary; libraryRoot: string; keepValues?: boolean },
): Promise<PublishPlan> {
  if (!SLUG.test(opts.slug)) throw new AgentError(ErrorCode.InvalidParams, `slug must be lower-case words with dashes, e.g. "spice-jar"; got "${opts.slug}"`);
  if (!SLUG.test(opts.category)) throw new AgentError(ErrorCode.InvalidParams, `bad category "${opts.category}"`);
  const index = await fetchIndex(opts.source, true);
  const categories = index?.categories.length ? index.categories : await fetchCategories(opts.source);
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
    ...(opts.keepValues ? { keepValues: true } : {}),
    getLayout: (lid) => lib.layouts.find((l) => l.doc.id === lid)?.doc,
    getComponent: (cid) => lib.components.find((c) => c.doc.id === cid)?.doc,
  });
  if (!r.ok || !r.value) {
    const errors = r.issues.filter((i) => i.severity === 'error');
    throw new AgentError(ErrorCode.InvalidTemplate, `can't publish: ${errors.length} problem(s):\n${r.issues.map((i) => `- ${i.severity === 'error' ? 'ERROR' : 'warning'} ${i.path || '(template)'}: ${i.message}`).join('\n')}`, r.issues);
  }
  const stripped = strippedSummary(doc as Template, r.value);
  if (opts.keepValues && stripped.length) {
    throw new AgentError(ErrorCode.Unsupported, `this registry keeps values, but core's preparePublish still strips them (${stripped.join('; ')}); it needs core's keepValues option`);
  }
  const json = `${JSON.stringify(r.value, null, 2)}\n`;
  const { dependencies, keptRegistryCopies } = await collectDependencies(r.value, lib, opts.libraryRoot, index);
  return {
    dependencies, keptRegistryCopies,
    template: r.value, id, path: `templates/${id}.json`, json, token: sha256(`${opts.source.url}\n${opts.keepValues ? 'keep' : 'strip'}\n${json}`).slice(0, 12), issues: r.issues,
    stripped,
    ...(existing ? { existing } : {}),
  };
}

/** The registry's categories from its hand-edited `registry.json` (used before any index exists). */
async function fetchCategories(src: RegistrySource): Promise<readonly { id: string; name: string }[]> {
  try {
    const res = await get(src, 'registry.json');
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
export function registryBuild(repoRoot: string, opts: { keepValues?: boolean } = {}): (cloneDir: string) => Promise<void> {
  return async (cloneDir) => {
    if (opts.keepValues) await markKeepValues(cloneDir);
    await runBuild(repoRoot, cloneDir);
  };
}

/** The user's own registry keeps values: `registry.json` `"keepValues": true` makes core's build accept them. */
async function markKeepValues(cloneDir: string): Promise<void> {
  const path = join(cloneDir, 'registry.json');
  let doc: Record<string, unknown> = {};
  try {
    doc = JSON.parse(await readFile(path, 'utf8')) as Record<string, unknown>;
  } catch {
    /* no registry.json yet */
  }
  if (doc.keepValues === true) return;
  await writeFile(path, `${JSON.stringify({ ...doc, keepValues: true }, null, 2)}\n`);
}

function runBuild(repoRoot: string, cloneDir: string): Promise<void> {
  return new Promise((resolvePromise, reject) => {
      const cli = join(repoRoot, 'app', 'core', 'src', 'node', 'registry-build.ts');
      execFile(process.execPath, [cli, 'build', cloneDir], { cwd: join(repoRoot, 'app', 'core'), windowsHide: true, timeout: 120_000 }, (err, _out, stderr) => {
        if (err) reject(new AgentError(ErrorCode.InvalidTemplate, `registry build failed (nothing was pushed): ${(stderr || err.message).trim().split('\n').slice(-8).join('\n')}`));
        else resolvePromise();
      });
  });
}
