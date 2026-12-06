import { describe, expect, it } from 'vitest';
import { androidUpdates, compareVersions, type UpdateNativeApi } from './updates-android.ts';
import { UpdateError } from './types.ts';

const manifest = (version: string) =>
  JSON.stringify({ version, notes: 'n', pub_date: '2026-12-06T00:00:00Z', android: { version, url: 'https://x/a.apk', sha256: 'ab', size: 100 } });

function fake(o: { status?: number; text?: string; allowed?: boolean; downloadError?: unknown } = {}) {
  const calls: string[] = [];
  let listener: ((p: { received: number; total: number | null }) => void) | undefined;
  const api: UpdateNativeApi = {
    fetchText: async () => ({ status: o.status ?? 200, text: o.text ?? manifest('0.2.0') }),
    canInstall: async () => ({ allowed: o.allowed ?? true }),
    openInstallSettings: async () => void calls.push('settings'),
    download: async (r) => {
      calls.push(`download ${r.name} ${r.sha256}`);
      if (o.downloadError) throw o.downloadError;
      listener?.({ received: 50, total: null });
      return { path: '/cache/updates/a.apk' };
    },
    install: async ({ path }) => void calls.push(`install ${path}`),
    addListener: async (_e, cb) => {
      listener = cb;
      return { remove: async () => void (listener = undefined) };
    },
  };
  return { api, calls };
}

describe('updates-android', () => {
  it('compares dotted versions numerically', () => {
    expect(compareVersions('0.10.0', '0.9.3')).toBe(1);
    expect(compareVersions('v0.1.0', '0.1')).toBe(0);
    expect(compareVersions('0.1.0-beta', '0.1.1')).toBe(-1);
  });

  it('offers a newer android build, downloads, flushes, then opens the installer', async () => {
    const { api, calls } = fake();
    const u = await androidUpdates(api, '0.1.0', async () => void calls.push('flush')).check();
    expect(u?.version).toBe('0.2.0');
    const progress: [number, number | null][] = [];
    await u!.install((r, t) => progress.push([r, t]));
    expect(calls).toEqual(['download PrintR-0.2.0 ab', 'flush', 'install /cache/updates/a.apk']);
    expect(progress).toEqual([[50, 100]]); // total falls back to the manifest size
  });

  it('is up to date for same/older versions, no android entry, or no release (404)', async () => {
    expect(await androidUpdates(fake({ text: manifest('0.1.0') }).api, '0.1.0', async () => {}).check()).toBeNull();
    expect(await androidUpdates(fake({ text: '{"version":"9.0.0","platforms":{}}' }).api, '0.1.0', async () => {}).check()).toBeNull();
    expect(await androidUpdates(fake({ status: 404, text: 'Not Found' }).api, '0.1.0', async () => {}).check()).toBeNull();
  });

  it('without install permission: opens the settings page and rejects permission-denied before downloading', async () => {
    const { api, calls } = fake({ allowed: false });
    const u = await androidUpdates(api, '0.1.0', async () => {}).check();
    await expect(u!.install()).rejects.toMatchObject({ code: 'permission-denied' });
    expect(calls).toEqual(['settings']);
  });

  it('maps native rejection codes; bad JSON / HTTP errors are network', async () => {
    const { api } = fake({ downloadError: Object.assign(new Error('sha256 mismatch'), { code: 'verify-failed' }) });
    const u = await androidUpdates(api, '0.1.0', async () => {}).check();
    await expect(u!.install()).rejects.toMatchObject({ code: 'verify-failed' });
    await expect(androidUpdates(fake({ text: '<html>' }).api, '0.1.0', async () => {}).check()).rejects.toBeInstanceOf(UpdateError);
    await expect(androidUpdates(fake({ status: 500 }).api, '0.1.0', async () => {}).check()).rejects.toMatchObject({ code: 'network' });
  });
});
