/**
 * `app.onBeforeClose` plumbing: callbacks that must run before the app goes away (editor autosave flush).
 * Desktop (Tauri) awaits them on window close, capped; Android fires them on pause (backgrounding), not awaited.
 */
export interface CloseHooks {
  add(cb: () => Promise<void> | void): () => void;
  /** Run every callback; resolves when all settle or after `capMs`, whichever is first. Never rejects. */
  run(capMs: number): Promise<void>;
  readonly size: number;
}

export function closeHooks(onFirstAdd?: () => void): CloseHooks {
  const cbs = new Set<() => Promise<void> | void>();
  let attached = false;
  return {
    add(cb) {
      cbs.add(cb);
      if (!attached) {
        attached = true;
        onFirstAdd?.();
      }
      return () => void cbs.delete(cb);
    },
    async run(capMs) {
      const all = Promise.allSettled([...cbs].map(async (cb) => cb()));
      let timer: ReturnType<typeof setTimeout> | undefined;
      const cap = new Promise<void>((r) => (timer = setTimeout(r, capMs)));
      await Promise.race([all, cap]);
      clearTimeout(timer);
    },
    get size() {
      return cbs.size;
    },
  };
}

/** Desktop waits at most this long for callbacks before closing the window. */
export const CLOSE_CAP_MS = 2000;
