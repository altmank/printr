/**
 * Registry sync (docs/registry.md "Sync"): fetch each source's index, download only files whose hash changed,
 * validate before accepting, keep the last good version of anything rejected, work offline from the cache.
 *
 * Cache layout, per source: `registry/<source id>/state.json` (the accepted index) and
 * `registry/<source id>/blob/<sha256>` (file bytes, content-addressed). The state is written only after a source has
 * fully synced, and unreferenced blobs are pruned after that, so an interrupted sync leaves the old state intact.
 */
import type { AssetResolver } from '../render/canvas.ts';
import { Component, Layout, Template } from '../schema/template.ts';
import type { Issue } from '../schema/validate.ts';
import type { RegistryCache } from './cache.ts';
import { checkBinaryFile, checkRegistryFile, type RegistryDocument } from './check.ts';
import { REGISTRY_LIMITS, REGISTRY_SCHEMA, RegistryIndex, sha256Hex, type RegistryCategory, type RegistryEntry, type RegistryFileRef } from './format.ts';

export interface RegistrySource {
  /** Stable id; names the cache folder. */
  id: string;
  /** Base URL; `index.json` and every path are relative to it. */
  url: string;
  name?: string;
}

export type SourceState =
  | 'updated' // index fetched; something changed
  | 'unchanged' // index fetched; nothing changed
  | 'cached' // not fetched (loadCachedRegistry)
  | 'offline' // fetch failed; serving the cache
  | 'error'; // the index was unusable (HTTP error, bad JSON, unknown format); serving the cache

export interface Rejection {
  path: string;
  issues: readonly Issue[];
  /** A previously accepted version is still in use. */
  kept: boolean;
}

export interface SourceStatus {
  id: string;
  url: string;
  name?: string;
  state: SourceState;
  /** `generated` of the index in use. */
  generated?: string;
  error?: string;
  /** Files downloaded and accepted in this sync. */
  downloaded: number;
  rejected: Rejection[];
}

export interface RegistryItem {
  source: string;
  entry: RegistryEntry;
}

/** The merged registries. Earlier sources win when two have the same kind and id. */
export interface RegistryLibrary {
  sources: SourceStatus[];
  categories: RegistryCategory[];
  /** Templates, components and layouts after merging, plus every source's assets. */
  entries: RegistryItem[];
  getTemplate(id: string): Template | undefined;
  getComponent(id: string): Component | undefined;
  getLayout(id: string): Layout | undefined;
  /** Bytes of a file (document, asset or thumbnail) of one source. */
  readFile(source: string, path: string): Promise<Uint8Array | undefined>;
  /** For `render({ assets })` of a template from `source`. */
  assets(source: string): AssetResolver;
  thumbnail(item: RegistryItem): Promise<Uint8Array | undefined>;
}

export interface SyncOptions {
  cache: RegistryCache;
  /** Defaults to the global `fetch` (inject a native HTTP client if needed). */
  fetch?: typeof fetch;
  signal?: AbortSignal;
  /** Parallel downloads per source (default 6). */
  concurrency?: number;
}

const CACHE_FORMAT = 'p1l-registry-cache/1';
interface CacheState {
  format: typeof CACHE_FORMAT;
  url: string;
  index: RegistryIndex;
}

const prefix = (source: string) => `registry/${source}/`;
const stateKey = (source: string) => `${prefix(source)}state.json`;
const blobKey = (source: string, sha: string) => `${prefix(source)}blob/${sha}`;

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const KIND_ORDER: Record<RegistryEntry['kind'], number> = { asset: 0, component: 1, layout: 2, template: 3 };
const DOC_SCHEMAS = { template: Template, component: Component, layout: Layout } as const;

type Docs = Map<string, RegistryDocument>; // `${kind}:${id}` → document
interface SourceResult {
  status: SourceStatus;
  index?: RegistryIndex;
  docs: Docs;
}

const docKey = (kind: string, id: string | undefined) => `${kind}:${id}`;

async function readState(cache: RegistryCache, source: string): Promise<CacheState | undefined> {
  const bytes = await cache.get(stateKey(source));
  if (!bytes) return undefined;
  try {
    const raw = JSON.parse(decoder.decode(bytes)) as Partial<CacheState>;
    const index = RegistryIndex.safeParse(raw.index);
    return raw.format === CACHE_FORMAT && index.success ? { format: CACHE_FORMAT, url: String(raw.url), index: index.data } : undefined;
  } catch {
    return undefined;
  }
}

/** Parse the accepted documents of a cached state (already validated when accepted; corrupt blobs are dropped). */
async function loadDocs(cache: RegistryCache, source: string, index: RegistryIndex): Promise<{ docs: Docs; index: RegistryIndex }> {
  const docs: Docs = new Map();
  const entries: RegistryEntry[] = [];
  for (const e of index.entries) {
    if (e.kind === 'asset') {
      entries.push(e);
      continue;
    }
    const bytes = await cache.get(blobKey(source, e.sha256));
    if (!bytes) continue;
    try {
      const r = DOC_SCHEMAS[e.kind].safeParse(JSON.parse(decoder.decode(bytes)));
      if (r.success) {
        docs.set(docKey(e.kind, e.id), r.data);
        entries.push(e);
      }
    } catch {
      // corrupt cache entry: dropped; the next sync downloads it again
    }
  }
  return { docs, index: { ...index, entries } };
}

async function fromCache(cache: RegistryCache, src: RegistrySource, state: SourceState, error?: string): Promise<SourceResult> {
  const status: SourceStatus = { id: src.id, url: src.url, name: src.name, state, error, downloaded: 0, rejected: [] };
  const cached = await readState(cache, src.id);
  if (!cached) return { status, docs: new Map() };
  const { docs, index } = await loadDocs(cache, src.id, cached.index);
  return { status: { ...status, generated: index.generated }, index, docs };
}

async function pool<T>(items: readonly T[], limit: number, run: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await run(items[next++]!);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

function baseUrl(url: string): string {
  return url.endsWith('/') ? url : `${url}/`;
}

async function fetchBytes(f: typeof fetch, url: string, limit: number, signal?: AbortSignal): Promise<Uint8Array> {
  const res = await f(url, { signal, cache: 'no-cache' });
  if (!res.ok) throw new HttpError(`HTTP ${res.status} for ${url}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length > limit) throw new HttpError(`${url} is larger than ${limit} bytes`);
  return bytes;
}

class HttpError extends Error {}

async function syncSource(src: RegistrySource, options: SyncOptions): Promise<SourceResult> {
  const { cache, signal } = options;
  const f = options.fetch ?? globalThis.fetch.bind(globalThis);
  const base = baseUrl(src.url);

  let indexBytes: Uint8Array;
  try {
    indexBytes = await fetchBytes(f, new URL('index.json', base).href, REGISTRY_LIMITS.index, signal);
  } catch (e) {
    if (signal?.aborted) throw e;
    return fromCache(cache, src, e instanceof HttpError ? 'error' : 'offline', (e as Error).message);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(decoder.decode(indexBytes));
  } catch {
    return fromCache(cache, src, 'error', 'index.json is not valid JSON');
  }
  const schema = (raw as { schema?: unknown } | null)?.schema;
  if (schema !== REGISTRY_SCHEMA) return fromCache(cache, src, 'error', `unsupported registry format ${JSON.stringify(schema)}`);
  const parsed = RegistryIndex.safeParse(raw);
  if (!parsed.success) {
    const i = parsed.error.issues[0]!;
    return fromCache(cache, src, 'error', `index.json: ${i.path.join('.')}: ${i.message}`);
  }
  const index = parsed.data;

  const prev = await readState(cache, src.id);
  const prevEntries = new Map((prev?.index.entries ?? []).map((e) => [e.path, e]));
  const blobs = new Set((await cache.keys(`${prefix(src.id)}blob/`)).map((k) => k.slice(k.lastIndexOf('/') + 1)));
  const status: SourceStatus = { id: src.id, url: src.url, name: src.name, state: 'unchanged', generated: index.generated, downloaded: 0, rejected: [] };
  const reject = (path: string, issues: readonly Issue[], kept: boolean): void => void status.rejected.push({ path, issues, kept });
  const issue = (path: string, message: string): Issue[] => [{ path, message, severity: 'error' }];

  // Duplicate paths, or duplicate ids within a kind: the first one listed wins.
  const seenPaths = new Set<string>();
  const seenIds = new Set<string>();
  const entries = index.entries.filter((e) => {
    const id = e.kind === 'asset' ? undefined : docKey(e.kind, e.id);
    if (seenPaths.has(e.path) || (id && seenIds.has(id))) {
      reject(e.path, issue(e.path, `duplicate ${seenPaths.has(e.path) ? 'path' : `${e.kind} id "${e.id}"`}`), false);
      return false;
    }
    seenPaths.add(e.path);
    if (id) seenIds.add(id);
    return true;
  });

  /** Fetch a file unless the cache has these exact bytes; verify size and hash. Returns undefined when cached. */
  const download = async (ref: RegistryFileRef): Promise<Uint8Array | 'cached'> => {
    if (blobs.has(ref.sha256)) return 'cached';
    const bytes = await fetchBytes(f, new URL(ref.path, base).href, ref.bytes, signal);
    if (bytes.length !== ref.bytes) throw new HttpError(`size ${bytes.length} doesn't match the index (${ref.bytes})`);
    if ((await sha256Hex(bytes)) !== ref.sha256) throw new HttpError("content doesn't match its sha256 in the index");
    return bytes;
  };
  const store = async (sha: string, bytes: Uint8Array) => {
    await cache.set(blobKey(src.id, sha), bytes);
    blobs.add(sha);
    status.downloaded++;
  };

  const docs: Docs = new Map();
  const accepted: RegistryEntry[] = [];
  const assetPaths = new Set<string>();
  const ctx = {
    getComponent: (id: string) => docs.get(docKey('component', id)) as Component | undefined,
    getLayout: (id: string) => docs.get(docKey('layout', id)) as Layout | undefined,
    assets: assetPaths,
  };

  /** Keep the previously accepted version of a rejected entry, if its bytes are still cached. */
  const keepPrevious = async (e: RegistryEntry, issues: readonly Issue[]): Promise<void> => {
    const old = prevEntries.get(e.path);
    const usable = old && old.kind === e.kind && old.id === e.id && blobs.has(old.sha256);
    if (usable && old.kind !== 'asset') {
      const bytes = await cache.get(blobKey(src.id, old.sha256));
      const r = bytes ? DOC_SCHEMAS[old.kind].safeParse(JSON.parse(decoder.decode(bytes))) : undefined;
      if (!r?.success) return reject(e.path, issues, false);
      docs.set(docKey(old.kind, old.id), r.data);
    }
    if (usable) {
      accepted.push(old);
      if (old.kind === 'asset') assetPaths.add(old.path);
    }
    reject(e.path, issues, Boolean(usable));
  };

  /** The entry's thumbnail if it downloads and checks out; else the previous one; else none. */
  const thumbnail = async (e: RegistryEntry): Promise<RegistryFileRef | undefined> => {
    const t = e.thumbnail;
    if (!t) return undefined;
    try {
      const got = await download(t);
      if (got !== 'cached') {
        const issues = checkBinaryFile(t.path, got, true);
        if (issues.length) throw new HttpError(issues[0]!.message);
        await store(t.sha256, got);
      }
      return t;
    } catch (err) {
      if (signal?.aborted) throw err;
      const old = prevEntries.get(e.path)?.thumbnail;
      const kept = old && blobs.has(old.sha256) ? old : undefined;
      reject(t.path, issue(t.path, (err as Error).message), Boolean(kept));
      return kept;
    }
  };

  const handle = async (e: RegistryEntry): Promise<void> => {
    let got: Uint8Array | 'cached';
    try {
      got = await download(e);
    } catch (err) {
      if (signal?.aborted) throw err;
      return keepPrevious(e, issue(e.path, (err as Error).message));
    }
    if (e.kind === 'asset') {
      if (got !== 'cached') {
        const issues = checkBinaryFile(e.path, got, false);
        if (issues.length) return keepPrevious(e, issues);
        await store(e.sha256, got);
      }
      assetPaths.add(e.path);
      accepted.push(e);
      return;
    }
    const bytes = got === 'cached' ? await cache.get(blobKey(src.id, e.sha256)) : got;
    if (!bytes) return keepPrevious(e, issue(e.path, 'cached copy disappeared'));
    const r = checkRegistryFile(e, bytes, ctx);
    if (!r.ok) return keepPrevious(e, r.issues);
    if (got !== 'cached') await store(e.sha256, got);
    docs.set(docKey(e.kind, e.id), r.value);
    accepted.push({ ...e, thumbnail: await thumbnail(e) });
  };

  // Assets, then components, then layouts, then templates, so references resolve against accepted files.
  for (const kind of ['asset', 'component', 'layout', 'template'] as const) {
    await pool(entries.filter((e) => e.kind === kind), options.concurrency ?? 6, handle);
  }

  accepted.sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.path.localeCompare(b.path));
  const next: RegistryIndex = { ...index, entries: accepted };
  const fingerprint = (es: readonly RegistryEntry[]) => es.map((e) => `${e.path}@${e.sha256}@${e.thumbnail?.sha256 ?? ''}`).sort().join('\n');
  const changed = !prev || fingerprint(prev.index.entries) !== fingerprint(accepted) || JSON.stringify(prev.index.categories) !== JSON.stringify(index.categories) || prev.index.name !== index.name;
  if (changed) status.state = 'updated';

  if (signal?.aborted) throw signal.reason;
  const state: CacheState = { format: CACHE_FORMAT, url: src.url, index: next };
  await cache.set(stateKey(src.id), encoder.encode(JSON.stringify(state)));
  const live = new Set(accepted.flatMap((e) => [e.sha256, ...(e.thumbnail ? [e.thumbnail.sha256] : [])]));
  for (const sha of blobs) if (!live.has(sha)) await cache.delete(blobKey(src.id, sha));
  return { status, index: next, docs };
}

function merge(results: readonly SourceResult[], cache: RegistryCache): RegistryLibrary {
  const docs = new Map<string, RegistryDocument>();
  const entries: RegistryItem[] = [];
  const categories = new Map<string, RegistryCategory>();
  const files = new Map<string, Map<string, string>>(); // source → path → sha256
  for (const r of results) {
    const paths = new Map<string, string>();
    files.set(r.status.id, paths);
    for (const c of r.index?.categories ?? []) if (!categories.has(c.id)) categories.set(c.id, c);
    for (const e of r.index?.entries ?? []) {
      paths.set(e.path, e.sha256);
      if (e.thumbnail) paths.set(e.thumbnail.path, e.thumbnail.sha256);
      if (e.kind === 'asset') {
        entries.push({ source: r.status.id, entry: e });
        continue;
      }
      const key = docKey(e.kind, e.id);
      const doc = r.docs.get(key);
      if (!doc || docs.has(key)) continue;
      docs.set(key, doc);
      entries.push({ source: r.status.id, entry: e });
    }
  }
  const readFile = async (source: string, path: string) => {
    const sha = files.get(source)?.get(path);
    return sha ? cache.get(blobKey(source, sha)) : undefined;
  };
  return {
    sources: results.map((r) => r.status),
    categories: [...categories.values()].sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity)),
    entries,
    getTemplate: (id) => docs.get(docKey('template', id)) as Template | undefined,
    getComponent: (id) => docs.get(docKey('component', id)) as Component | undefined,
    getLayout: (id) => docs.get(docKey('layout', id)) as Layout | undefined,
    readFile,
    assets: (source) => async (path) => {
      const bytes = await readFile(source, path);
      if (!bytes) throw new Error(`asset not in registry "${source}": ${path}`);
      return bytes;
    },
    thumbnail: (item) => (item.entry.thumbnail ? readFile(item.source, item.entry.thumbnail.path) : Promise.resolve(undefined)),
  };
}

function checkSources(sources: readonly RegistrySource[]): void {
  const ids = new Set<string>();
  for (const s of sources) {
    if (!/^[a-z0-9][a-z0-9._-]*$/.test(s.id)) throw new RangeError(`registry source id "${s.id}": use lower-case letters, digits, . _ -`);
    if (ids.has(s.id)) throw new RangeError(`duplicate registry source id "${s.id}"`);
    ids.add(s.id);
  }
}

/**
 * Sync every source (in parallel), then merge in priority order. Never throws for network or content problems
 * (they are reported in `sources`); throws only when `signal` aborts or the cache itself fails.
 */
export async function syncRegistry(sources: readonly RegistrySource[], options: SyncOptions): Promise<RegistryLibrary> {
  checkSources(sources);
  const results = await Promise.all(sources.map((s) => syncSource(s, options)));
  return merge(results, options.cache);
}

/** The merged library from the cache alone: instant startup and offline use. */
export async function loadCachedRegistry(sources: readonly RegistrySource[], options: Pick<SyncOptions, 'cache'>): Promise<RegistryLibrary> {
  checkSources(sources);
  const results = await Promise.all(sources.map((s) => fromCache(options.cache, s, 'cached')));
  return merge(results, options.cache);
}
