/**
 * Template sources: where synced templates come from (p1l-registry/1, docs/registry.md).
 * The list is ordered: earlier sources win on id collisions. There is no built-in registry: a new install starts
 * empty and the user adds their own. Stored in localStorage separately from Settings (it carries sync state).
 */
import { useSyncExternalStore } from 'react';

export interface TemplateSource {
  readonly id: string;
  /** Base URL that holds index.json, ending in '/'. */
  readonly url: string;
  readonly name: string;
  readonly enabled: boolean;
  /** The user's own registry: publishing keeps their values and defaults and may commit straight to main. */
  readonly mine?: boolean;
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


interface Stored {
  sources: TemplateSource[];
  state: Record<string, SourceState>;
}

function load(): Stored {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<Stored>) : {};
    // Older installs carried a built-in source flagged `builtin`; it stays as an ordinary, removable source.
    const sources = Array.isArray(parsed.sources) ? parsed.sources.map(({ builtin: _b, ...src }: TemplateSource & { builtin?: boolean }) => src) : [];
    // a sync interrupted by closing the app is not "syncing" any more
    const state = Object.fromEntries(
      Object.entries(parsed.state ?? {}).map(([k, v]) => [k, v.status === 'syncing' ? { ...v, status: 'never' as const } : v]),
    );
    return { sources, state };
  } catch {
    return { sources: [], state: {} };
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
  const src: TemplateSource = { id: `src-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, url, name: name?.trim() || sourceNameFromUrl(url), enabled: true };
  commit({ ...current, sources: [...current.sources, src] });
  return src;
}

export function removeSource(id: string): void {
  const { [id]: _gone, ...state } = current.state;
  commit({ sources: current.sources.filter((s) => s.id !== id), state });
}

export function setSourceEnabled(id: string, enabled: boolean): void {
  commit({ ...current, sources: current.sources.map((s) => (s.id === id ? { ...s, enabled } : s)) });
}

export function setSourceMine(id: string, mine: boolean): void {
  commit({ ...current, sources: current.sources.map((s) => (s.id === id ? { ...s, mine } : s)) });
}

/** True when `repo` ("owner/name") is a GitHub source the user marked as their own. */
export function isMyRepo(repo: string | null | undefined): boolean {
  return !!repo && current.sources.some((s) => s.mine && githubRepoOf(s.url) === repo);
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

/** "owner/name" when the source is a GitHub repo (raw.githubusercontent.com), else null. Publishing needs one. */
export function githubRepoOf(url: string): string | null {
  const m = /^https:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\//.exec(url);
  return m ? `${m[1]}/${m[2]}` : null;
}

/** Tests only: reload from storage (as on app start), or reset to empty. */
export function __resetSources(fromStorage = false): void {
  if (fromStorage) {
    current = load();
    listeners.forEach((l) => l());
  } else commit({ sources: [], state: {} });
}
