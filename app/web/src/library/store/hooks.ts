import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { HistoryEntry, PrintStats } from './history';
import { labelStore, presetStore, printHistory } from './instance';
import type { Preset } from './presets';
import type { SavedLabel } from './types';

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

const subscribeHistory = (cb: () => void) => printHistory.subscribe(cb);

/** Every recorded print, newest first. */
export function useHistory(): readonly HistoryEntry[] {
  return useSyncExternalStore(subscribeHistory, printHistory.entries, printHistory.entries);
}

/** How often a label was printed (per the kept history); undefined when never. */
export function usePrintStats(labelId: string): PrintStats | undefined {
  useHistory();
  return printHistory.statsFor(labelId);
}

const subscribePresets = (cb: () => void) => presetStore.subscribe(cb);

/** Every preset, oldest first. */
export function useAllPresets(): readonly Preset[] {
  return useSyncExternalStore(subscribePresets, presetStore.all, presetStore.all);
}

/** One template's presets. */
export function usePresets(templateId: string | undefined): readonly Preset[] {
  useAllPresets();
  return templateId ? presetStore.forTemplate(templateId) : NO_PRESETS;
}
const NO_PRESETS: readonly Preset[] = [];
