/**
 * Which part of the library Home shows, kept across navigation (open a label, come back, same place).
 * `library`: everything; `mine`: My labels; `templates`: the bundled gallery (optionally one category).
 */
import { useSyncExternalStore } from 'react';

export type HomeSection = 'library' | 'mine' | 'templates';
export interface HomeView {
  readonly section: HomeSection;
  readonly category: string | undefined;
  readonly query: string;
}

let view: HomeView = { section: 'library', category: undefined, query: '' };
const listeners = new Set<() => void>();

export function setHomeView(patch: Partial<HomeView>): void {
  view = { ...view, ...patch };
  listeners.forEach((l) => l());
}

export function useHomeView(): HomeView {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => view,
    () => view,
  );
}
