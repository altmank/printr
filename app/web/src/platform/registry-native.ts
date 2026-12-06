/**
 * Native persistent `RegistryCache`s for the template registry (docs/registry.md), plus the desktop-only publisher.
 *   - Tauri: Rust commands cache_get/set/delete/keys → <app data>/registry (app/desktop/src-tauri/src/registry.rs).
 *   - Android: Capacitor Filesystem, Directory.Data/registry.
 * Both store one file per key; the name is the key percent-encoded (same scheme on both sides), so keys like
 * `registry/<source>/blob/<sha256>` stay flat and reversible. A plain browser keeps p1-ux's IndexedDB cache.
 */
import type { RegistryCache } from '@p1l/core';
import type { TauriApi } from './ble-tauri.ts';

/** Bytes outside [A-Za-z0-9._-] → %XX (UTF-8). Matches encode_key in registry.rs. */
export function encodeKey(key: string): string {
  let out = '';
  for (const b of new TextEncoder().encode(key)) {
    const c = String.fromCharCode(b);
    out += /[A-Za-z0-9._-]/.test(c) ? c : `%${b.toString(16).toUpperCase().padStart(2, '0')}`;
  }
  if (out === '') return '%00empty';
  if (out === '.' || out === '..') return out.replaceAll('.', '%2E');
  return out;
}

export function decodeKey(name: string): string | undefined {
  if (name === '%00empty') return '';
  const bytes: number[] = [];
  for (let i = 0; i < name.length; ) {
    if (name[i] === '%') {
      const v = Number.parseInt(name.slice(i + 1, i + 3), 16);
      if (!/^[0-9A-Fa-f]{2}$/.test(name.slice(i + 1, i + 3))) return undefined;
      bytes.push(v);
      i += 3;
    } else {
      bytes.push(name.charCodeAt(i));
      i += 1;
    }
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes));
  } catch {
    return undefined;
  }
}

const isNotFound = (e: unknown): boolean => String((e as Error)?.message ?? e).startsWith('not-found');

export function tauriRegistryCache(api: Pick<TauriApi, 'invoke'>): RegistryCache {
  return {
    async get(key) {
      try {
        const buf = (await api.invoke('cache_get', { key })) as ArrayBuffer | number[];
        return buf instanceof ArrayBuffer ? new Uint8Array(buf) : Uint8Array.from(buf);
      } catch (e) {
        if (isNotFound(e)) return undefined;
        throw e;
      }
    },
    async set(key, bytes) {
      await api.invoke('cache_set', { key, bytes: Array.from(bytes) });
    },
    async delete(key) {
      await api.invoke('cache_delete', { key });
    },
    async keys(prefix) {
      return (await api.invoke('cache_keys', { prefix })) as string[];
    },
  };
}

/** The subset of @capacitor/filesystem the cache uses (injectable for tests). */
export interface FsApi {
  readFile(o: { path: string; directory: string }): Promise<{ data: string | Blob }>;
  writeFile(o: { path: string; directory: string; data: string; recursive?: boolean }): Promise<unknown>;
  deleteFile(o: { path: string; directory: string }): Promise<void>;
  rename(o: { from: string; to: string; directory: string; toDirectory?: string }): Promise<void>;
  readdir(o: { path: string; directory: string }): Promise<{ files: { name: string }[] }>;
  mkdir(o: { path: string; directory: string; recursive?: boolean }): Promise<void>;
  stat?(o: { path: string; directory: string }): Promise<{ type: string }>;
}

const toBase64 = (bytes: Uint8Array): string => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const fromBase64 = (b64: string): Uint8Array => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

export function capacitorRegistryCache(fs: FsApi, directory = 'DATA', dir = 'registry'): RegistryCache {
  let ready: Promise<void> | undefined;
  // Stat first: Capacitor logs every rejected call, so mkdir on an existing folder (every start after the first) would
  // log OS-PLUG-FILE-0010 "already exists" even though it is harmless. Missing stat only happens on the first run.
  const ensureDir = () =>
    (ready ??= (async () => {
      const exists = await fs.stat?.({ path: dir, directory }).then((st) => st.type === 'directory', () => false);
      if (!exists) await fs.mkdir({ path: dir, directory, recursive: true }).catch(() => {});
    })());
  const path = (key: string) => `${dir}/${encodeKey(key)}`;
  return {
    async get(key) {
      try {
        const { data } = await fs.readFile({ path: path(key), directory });
        return typeof data === 'string' ? fromBase64(data) : new Uint8Array(await data.arrayBuffer());
      } catch {
        return undefined; // Capacitor rejects with "File does not exist"; any unreadable file counts as missing
      }
    },
    async set(key, bytes) {
      await ensureDir();
      // Write then rename, so a crash never leaves a half-written file under the real name.
      const tmp = `${path(key)}.~tmp`;
      await fs.writeFile({ path: tmp, directory, data: toBase64(bytes) });
      await fs.deleteFile({ path: path(key), directory }).catch(() => {});
      await fs.rename({ from: tmp, to: path(key), directory, toDirectory: directory });
    },
    async delete(key) {
      await fs.deleteFile({ path: path(key), directory }).catch(() => {});
    },
    async keys(prefix) {
      await ensureDir();
      const { files } = await fs.readdir({ path: dir, directory });
      return files
        .map((f) => f.name)
        .filter((n) => !n.endsWith('.~tmp'))
        .map(decodeKey)
        .filter((k): k is string => k !== undefined && k.startsWith(prefix))
        .sort();
    },
  };
}

// ------------------------------------------------------------------ publish (desktop only)

export interface PublishFile {
  /** Repo-relative path, forward slashes, e.g. "templates/kitchen/jar.json". */
  path: string;
  content: string;
}
export interface PublishRequest {
  files: PublishFile[];
  /** Commit message; its first line is the PR title. */
  message: string;
  /** 'pr' (default): a branch and a pull request (via the user's fork if they can't push). 'push': straight to main. */
  mode?: 'pr' | 'push';
  body?: string;
  /**
   * The user's registry: "owner/name" or a git URL. There is no default repo; the desktop app rejects a malformed one
   * with "invalid-repo: …" (and a missing one with "no-repo: …").
   */
  repo: string;
}
export interface PublishResult {
  mode: 'pr' | 'push';
  commit: string;
  branch: string;
  /** The PR URL in 'pr' mode. */
  url: string | null;
  /** Files were already identical: no commit, no PR. */
  unchanged: boolean;
}
export interface PublishStatus {
  git: boolean;
  gh: boolean;
  /** GitHub login from `gh`, when signed in. */
  login: string | null;
  repo: string;
  /** 'ADMIN' | 'MAINTAIN' | 'WRITE' | 'TRIAGE' | 'READ' | null. Push mode needs WRITE or better. */
  permission: string | null;
  cloneDir: string;
}
/** Publishing templates to the shared GitHub repo with the user's `gh` login. Only the desktop app has one. */
export interface TemplatePublisher {
  /** repo: the user's registry ("owner/name" or a git URL). */
  status(repo: string): Promise<PublishStatus>;
  publish(req: PublishRequest): Promise<PublishResult>;
}

export function tauriPublisher(api: Pick<TauriApi, 'invoke'>): TemplatePublisher {
  return {
    status: async (repo) => (await api.invoke('publish_status', { repo })) as PublishStatus,
    publish: async (req) => (await api.invoke('publish_template', { req })) as PublishResult,
  };
}
