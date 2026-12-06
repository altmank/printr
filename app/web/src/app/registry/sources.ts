/**
 * Template sources: where synced templates come from (p1l-registry/1, docs/registry.md).
 * The list is ordered: earlier sources win on id collisions. The default public registry is always first and
 * can be turned off but not removed. Stored in localStorage separately from Settings (it carries sync state).
 */
import { useSyncExternalStore } from 'react';

export const DEFAULT_SOURCE_URL = 'https://raw.githubusercontent.com/altmank/printr-templates/main/';

export interface TemplateSource {
  readonly id: string;
  /** Base URL that holds index.json, ending in '/'. */
  readonly url: string;
  readonly name: string;
  readonly enabled: boolean;
  /** The built-in public registry: can be disabled, not removed. */
  readonly builtin?: boolean;
}

export type SourceSyncStatus = 'never' | 'syncing' | 'updated' | 'unchanged' | 'offline' | 'error';

export interface SourceState {
  readonly status: SourceSyncStatus;
  /** Epoch ms of the last sync that reached the source (updated or unchanged). */
  readonly lastSyncedAt?: number;
  readonly templates?: number;
  /** Files the source served that failed checks (kept on the last good version). */
  readonly rejected?: number;
  readonly error?: string;
}

const KEY = 'printr.templateSources';

export const DEFAULT_SOURCES: readonly TemplateSource[] = [
  { id: 'printr', url: DEFAULT_SOURCE_URL, name: 'PrintR templates', enabled: true, builtin: true },
];

interface Stored {
  sources: TemplateSource[];
  state: Record<string, SourceState>;
}

function load(): Stored {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<Stored>) : {};
    const sources = Array.isArray(parsed.sources) && parsed.sources.length ? parsed.sources : [...DEFAULT_SOURCES];
    // the builtin source is always present (first if it was lost)
    if (!sources.some((s) => s.builtin)) sources.unshift(DEFAULT_SOURCES[0]!);
    // a sync interrupted by closing the app is not "syncing" any more
    const state = Object.fromEntries(
      Object.entries(parsed.state ?? {}).map(([k, v]) => [k, v.status === 'syncing' ? { ...v, status: 'never' as const } : v]),
    );
    return { sources, state };
  } catch {
    return { sources: [...DEFAULT_SOURCES], state: {} };
  }
}

let current: Stored = load();
const listeners = new Set<() => void>();

function commit(next: Stored) {
  current = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // storage blocked: keep in memory
  }
  listeners.forEach((l) => l());
}

export function getSources(): readonly TemplateSource[] {
  return current.sources;
}

export function getSourceState(id: string): SourceState {
  return current.state[id] ?? { status: 'never' };
}

export function subscribeSources(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useTemplateSources(): Stored {
  return useSyncExternalStore(subscribeSources, () => current, () => current);
}

/** Normalise user input to a registry base URL. github.com/<o>/<r> becomes its raw main branch. Throws on junk. */
export function normaliseSourceUrl(input: string): string {
  let s = input.trim();
  if (!/^https?:\/\//i.test(s)) s = `https://${s}`;
  const u = new URL(s);
  if (u.protocol !== 'https:' && u.hostname !== 'localhost' && u.hostname !== '127.0.0.1') {
    throw new Error('Use an https:// address.');
  }
  if (u.hostname === 'github.com') {
    const [owner, repo, kind, branch, ...rest] = u.pathname.split('/').filter(Boolean);
    if (!owner || !repo) throw new Error('Add the repository, e.g. github.com/you/your-templates.');
    const ref = kind === 'tree' && branch ? branch : 'main';
    const sub = kind === 'tree' ? rest.join('/') : '';
    return `https://raw.githubusercontent.com/${owner}/${repo.replace(/\.git$/, '')}/${ref}/${sub ? `${sub}/` : ''}`;
  }
  let href = u.href.replace(/index\.json$/, '');
  if (!href.endsWith('/')) href += '/';
  return href;
}

export function sourceNameFromUrl(url: string): string {
  const m = /raw\.githubusercontent\.com\/([^/]+)\/([^/]+)/.exec(url);
  if (m) return `${m[1]}/${m[2]}`;
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export function addSource(input: string, name?: string): TemplateSource {
  const url = normaliseSourceUrl(input);
  if (current.sources.some((s) => s.url === url)) throw new Error('That source is already in the list.');
  const src: TemplateSource = { id: `src-${Date.now().toString(36)}`, url, name: name?.trim() || sourceNameFromUrl(url), enabled: true };
  commit({ ...current, sources: [...current.sources, src] });
  return src;
}

export function removeSource(id: string): void {
  const { [id]: _gone, ...state } = current.state;
  commit({ sources: current.sources.filter((s) => s.id !== id || s.builtin), state });
}

export function setSourceEnabled(id: string, enabled: boolean): void {
  commit({ ...current, sources: current.sources.map((s) => (s.id === id ? { ...s, enabled } : s)) });
}

export function moveSource(id: string, dir: -1 | 1): void {
  const list = [...current.sources];
  const i = list.findIndex((s) => s.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j]!, list[i]!];
  commit({ ...current, sources: list });
}

export function setSourceState(id: string, patch: Partial<SourceState>): void {
  commit({ ...current, state: { ...current.state, [id]: { ...getSourceState(id), ...patch } } });
}

/** Tests only. */
export function __resetSources(): void {
  commit({ sources: [...DEFAULT_SOURCES], state: {} });
}
