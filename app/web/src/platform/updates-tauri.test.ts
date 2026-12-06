import { describe, expect, it, vi } from 'vitest';
import { UpdateError } from './types.ts';
import { tauriUpdates, type TauriUpdate } from './updates-tauri.ts';

function fakeUpdate(over: Partial<TauriUpdate> = {}): TauriUpdate & { order: string[] } {
  const order: string[] = [];
  return {
    order,
    version: '0.2.0',
    body: 'notes',
    date: '2026-12-06',
    download: vi.fn(async (cb) => {
      cb?.({ event: 'Started', data: { contentLength: 100 } });
      cb?.({ event: 'Progress', data: { chunkLength: 60 } });
      cb?.({ event: 'Progress', data: { chunkLength: 40 } });
      cb?.({ event: 'Finished' });
      order.push('download');
    }),
    install: vi.fn(async () => void order.push('install')),
    ...over,
  };
}

describe('tauriUpdates', () => {
  it('returns null when up to date', async () => {
    const u = tauriUpdates({ check: async () => null, relaunch: vi.fn() }, '0.1.0', vi.fn());
    expect(await u.check()).toBeNull();
    expect(u.installKind).toBe('restart');
  });

  it('downloads with progress, flushes, then installs and relaunches', async () => {
    const up = fakeUpdate();
    const relaunch = vi.fn(async () => void up.order.push('relaunch'));
    const flush = vi.fn(async () => void up.order.push('flush'));
    const avail = await tauriUpdates({ check: async () => up, relaunch }, '0.1.0', flush).check();
    expect(avail).toMatchObject({ version: '0.2.0', notes: 'notes', date: '2026-12-06' });
    const progress: Array<[number, number | null]> = [];
    await avail!.install((r, t) => progress.push([r, t]));
    expect(up.order).toEqual(['download', 'flush', 'install', 'relaunch']);
    expect(progress.at(-1)).toEqual([100, 100]);
  });

  it('maps errors: check → network, bad signature → verify-failed, and does not flush on a failed download', async () => {
    const failing = tauriUpdates({ check: async () => Promise.reject(new Error('dns')), relaunch: vi.fn() }, '0.1.0', vi.fn());
    await expect(failing.check()).rejects.toMatchObject({ code: 'network' });
    const flush = vi.fn();
    const up = fakeUpdate({ download: async () => Promise.reject(new Error('minisign: signature mismatch')) });
    const avail = await tauriUpdates({ check: async () => up, relaunch: vi.fn() }, '0.1.0', flush).check();
    const err = await avail!.install().catch((e) => e);
    expect(err).toBeInstanceOf(UpdateError);
    expect(err.code).toBe('verify-failed');
    expect(flush).not.toHaveBeenCalled();
  });
});
