/**
 * Debounced autosave: watches `docVersion` and writes the document through `save` after `delay` ms without a document
 * change. UI-only store updates (hover, render results, selection) neither save nor push the timer back.
 * Pure (no React) so it is testable; the designer screen starts it and flushes on page hide and unmount.
 */
import type { Template } from '@p1l/core';
import type { EditorStore } from './store';

export type SaveState = 'saved' | 'unsaved' | 'saving' | 'error';

export interface Autosave {
  /** Write now if there are unsaved changes (route change, page hide). */
  flush(): Promise<void>;
  dispose(): void;
}

export function startAutosave(
  store: EditorStore,
  save: (doc: Template) => Promise<unknown>,
  onState: (s: SaveState) => void,
  delay = 600,
): Autosave {
  let savedVersion = store.getState().docVersion;
  let seenVersion = savedVersion;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let inflight: Promise<void> = Promise.resolve();

  const write = (): Promise<void> => {
    clearTimeout(timer);
    timer = undefined;
    const { doc, docVersion } = store.getState();
    if (docVersion === savedVersion) return inflight;
    onState('saving');
    inflight = inflight
      .then(() => save(doc))
      .then(() => {
        savedVersion = docVersion;
        onState(store.getState().docVersion === savedVersion ? 'saved' : 'unsaved');
      })
      .catch(() => onState('error'));
    return inflight;
  };

  const off = store.subscribe(() => {
    const { docVersion } = store.getState();
    if (docVersion === seenVersion) return;
    seenVersion = docVersion;
    onState('unsaved');
    clearTimeout(timer);
    timer = setTimeout(() => void write(), delay);
  });

  return {
    flush: write,
    dispose() {
      off();
      clearTimeout(timer);
    },
  };
}
