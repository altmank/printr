import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { SavedLabel } from './types';
import { labelStore } from './instance';

const subscribe = (cb: () => void) => labelStore.subscribe(() => cb());

/** All saved labels, newest first. Re-renders on any change. */
export function useLabels(): readonly SavedLabel[] {
  return useSyncExternalStore(subscribe, labelStore.snapshot, labelStore.snapshot);
}

/** One saved label (undefined while loading or when missing). */
export function useLabel(id: string): SavedLabel | undefined {
  const labels = useLabels();
  return useMemo(() => labels.find((l) => l.id === id), [labels, id]);
}

/** Print history for all templates (bundled + saved). */
export function usePrints() {
  return useSyncExternalStore(subscribe, labelStore.prints, labelStore.prints);
}

/** Ids of the most recently printed templates or labels that still resolve, newest first. */
export function useRecents(limit = 8): readonly string[] {
  const prints = usePrints();
  useLabels(); // a deleted label must drop out
  return [...prints.values()]
    .filter((p) => p.lastPrintedAt > 0 && labelStore.resolveTemplate(p.id))
    .sort((a, b) => b.lastPrintedAt - a.lastPrintedAt)
    .slice(0, limit)
    .map((p) => p.id);
}

/** Ids of favorite templates and labels. */
export function useFavorites(): readonly string[] {
  const prints = usePrints();
  const labels = useLabels();
  return [
    ...labels.filter((l) => l.favorite).map((l) => l.id),
    ...[...prints.values()].filter((p) => p.favorite && labelStore.resolveTemplate(p.id)).map((p) => p.id),
  ];
}

/** True once IndexedDB has loaded. */
export function useStoreReady(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let live = true;
    void labelStore.ready.then(() => live && setReady(true));
    return () => {
      live = false;
    };
  }, []);
  return ready;
}
