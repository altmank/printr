import { describe, expect, it, vi } from 'vitest';
import { closeHooks } from './before-close.ts';

describe('closeHooks', () => {
  it('attaches once, runs all callbacks, survives a throwing one, honours unregister', async () => {
    const attach = vi.fn();
    const h = closeHooks(attach);
    const a = vi.fn();
    const b = vi.fn(async () => {
      throw new Error('x');
    });
    const offC = h.add(() => {
      throw new Error('never');
    });
    h.add(a);
    h.add(b);
    offC();
    await h.run(100);
    expect(attach).toHaveBeenCalledTimes(1);
    expect(a).toHaveBeenCalledOnce();
    expect(b).toHaveBeenCalledOnce();
  });

  it('stops waiting at the cap', async () => {
    const h = closeHooks();
    h.add(() => new Promise<void>(() => {}));
    const t = Date.now();
    await h.run(50);
    expect(Date.now() - t).toBeLessThan(500);
  });
});
