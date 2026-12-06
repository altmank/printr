/**
 * Android self-update: latest.json from GitHub Releases (`android` entry: {version, url, sha256, size}, written by
 * tools/release/latest-json.mjs), APK downloaded and checked natively (sha256 + same package + same signing key), then
 * handed to the system installer (PrintrUpdatePlugin.java). Android shows its own confirm screen and restarts nothing:
 * the user reopens PrintR after it installs. Needs the per-app "Install unknown apps" permission; without it install()
 * opens that settings page and rejects with `permission-denied`, and the UI asks the user to try again.
 */
import { UpdateError, type AvailableUpdate, type UpdateErrorCode, type UpdatePlatform } from './types.ts';

export const MANIFEST_URL = 'https://github.com/altmank/printr/releases/latest/download/latest.json';

/** The native plugin surface (PrintrUpdatePlugin.java), injectable for tests. */
export interface UpdateNativeApi {
  fetchText(o: { url: string }): Promise<{ status: number; text: string }>;
  canInstall(): Promise<{ allowed: boolean }>;
  openInstallSettings(): Promise<void>;
  download(o: { url: string; sha256: string; name: string }): Promise<{ path: string }>;
  install(o: { path: string }): Promise<void>;
  addListener(
    event: 'progress',
    cb: (p: { received: number; total: number | null }) => void,
  ): Promise<{ remove(): Promise<void> }>;
}

interface AndroidEntry {
  version: string;
  url: string;
  sha256: string;
  size?: number;
}

/** -1, 0, 1 for numeric dotted versions ("0.10.0" > "0.9.3"); anything after '-' or '+' is ignored. */
export function compareVersions(a: string, b: string): number {
  const parts = (v: string) => (v.replace(/^v/, '').split(/[-+]/)[0] ?? '').split('.').map((n) => Number.parseInt(n, 10) || 0);
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return Math.sign(d);
  }
  return 0;
}

const CODES: readonly UpdateErrorCode[] = ['network', 'verify-failed', 'permission-denied', 'io'];
const errorOf = (e: unknown, fallback: UpdateErrorCode): UpdateError => {
  if (e instanceof UpdateError) return e;
  const code = (e as { code?: unknown })?.code;
  const msg = e instanceof Error ? e.message : String(e);
  return new UpdateError(CODES.includes(code as UpdateErrorCode) ? (code as UpdateErrorCode) : fallback, msg, { cause: e });
};

export function androidUpdates(
  api: UpdateNativeApi,
  currentVersion: string,
  flush: () => Promise<void>,
  manifestUrl = MANIFEST_URL,
): UpdatePlatform {
  return {
    installKind: 'system-installer',
    currentVersion,
    async check() {
      let manifest: { notes?: string; pub_date?: string; android?: AndroidEntry };
      try {
        const r = await api.fetchText({ url: manifestUrl });
        if (r.status === 404) return null; // no published release yet
        if (r.status >= 400) throw new UpdateError('network', `latest.json: HTTP ${r.status}`);
        manifest = JSON.parse(r.text);
      } catch (e) {
        throw errorOf(e, 'network');
      }
      const a = manifest.android;
      if (!a?.version || !a.url || !a.sha256 || compareVersions(a.version, currentVersion) <= 0) return null;
      const available: AvailableUpdate = {
        version: a.version,
        notes: manifest.notes || undefined,
        date: manifest.pub_date || undefined,
        async install(onProgress) {
          // Permission first, so the user doesn't wait for a download that can't be installed.
          if (!(await api.canInstall().catch(() => ({ allowed: true }))).allowed) {
            await api.openInstallSettings().catch(() => {});
            throw new UpdateError('permission-denied', 'Install unknown apps is not allowed for PrintR yet');
          }
          const sub = onProgress
            ? await api.addListener('progress', (p) => onProgress(p.received, p.total ?? a.size ?? null))
            : undefined;
          let path: string;
          try {
            ({ path } = await api.download({ url: a.url, sha256: a.sha256, name: `PrintR-${a.version}` }));
          } catch (e) {
            throw errorOf(e, 'network');
          } finally {
            await sub?.remove();
          }
          await flush().catch(() => {}); // the installer replaces the app process; save first
          try {
            await api.install({ path });
          } catch (e) {
            throw errorOf(e, 'io');
          }
        },
      };
      return available;
    },
  };
}
