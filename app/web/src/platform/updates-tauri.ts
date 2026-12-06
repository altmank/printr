/**
 * Desktop self-update: Tauri updater plugin against GitHub Releases (latest.json + minisign .sig; endpoint and
 * public key in app/desktop/src-tauri/tauri.conf.json). Install = download (signature-checked) → flush
 * onBeforeClose callbacks → NSIS passive install, which closes and restarts the app.
 */
import { UpdateError, type AvailableUpdate, type UpdatePlatform } from './types.ts';

/** The plugin surface used here (subset of @tauri-apps/plugin-updater's Update), injectable for tests. */
export interface TauriUpdate {
  version: string;
  body?: string;
  date?: string;
  download(onEvent?: (e: DownloadEvent) => void): Promise<void>;
  install(): Promise<void>;
}
export type DownloadEvent =
  | { event: 'Started'; data: { contentLength?: number } }
  | { event: 'Progress'; data: { chunkLength: number } }
  | { event: 'Finished' };

export interface TauriUpdaterApi {
  check(): Promise<TauriUpdate | null>;
  relaunch(): Promise<void>;
}

const errorOf = (e: unknown, fallback: 'network' | 'io'): UpdateError => {
  if (e instanceof UpdateError) return e;
  const msg = e instanceof Error ? e.message : String(e);
  const code = /signature|minisign|verify/i.test(msg) ? 'verify-failed' : fallback;
  return new UpdateError(code, msg, { cause: e });
};

export function tauriUpdates(api: TauriUpdaterApi, currentVersion: string, flush: () => Promise<void>): UpdatePlatform {
  return {
    installKind: 'restart',
    currentVersion,
    async check() {
      let u: TauriUpdate | null;
      try {
        u = await api.check();
      } catch (e) {
        throw errorOf(e, 'network');
      }
      if (!u) return null;
      const update = u;
      const available: AvailableUpdate = {
        version: update.version,
        notes: update.body || undefined,
        date: update.date || undefined,
        async install(onProgress) {
          let total: number | null = null;
          let received = 0;
          try {
            await update.download((e) => {
              if (e.event === 'Started') total = e.data.contentLength ?? null;
              else if (e.event === 'Progress') received += e.data.chunkLength;
              onProgress?.(received, total);
            });
          } catch (e) {
            throw errorOf(e, 'network');
          }
          await flush(); // the installer closes the app: save edits first
          try {
            await update.install();
            await api.relaunch(); // Windows: usually not reached, the installer restarts the app
          } catch (e) {
            throw errorOf(e, 'io');
          }
        },
      };
      return available;
    },
  };
}
