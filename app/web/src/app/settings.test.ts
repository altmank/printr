import { beforeEach, describe, expect, it, vi } from 'vitest';

describe('settings', () => {
  beforeEach(() => {
    const mem = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
      removeItem: (k: string) => void mem.delete(k),
    });
    vi.resetModules();
  });

  it('starts from defaults and persists patches', async () => {
    const m = await import('./settings');
    expect(m.getSettings()).toEqual(m.DEFAULT_SETTINGS);
    m.setSettings({ units: 'dots' });
    expect(m.getSettings().units).toBe('dots');
    expect(JSON.parse(localStorage.getItem('p1l.settings') ?? '{}').units).toBe('dots');
  });

  it('merges stored values over defaults (new keys keep defaults)', async () => {
    localStorage.setItem('p1l.settings', JSON.stringify({ snapping: false }));
    const m = await import('./settings');
    expect(m.getSettings().snapping).toBe(false);
    expect(m.getSettings().dither).toBe('atkinson');
  });

  it('survives corrupt storage', async () => {
    localStorage.setItem('p1l.settings', '{nope');
    const m = await import('./settings');
    expect(m.getSettings()).toEqual(m.DEFAULT_SETTINGS);
  });
});
