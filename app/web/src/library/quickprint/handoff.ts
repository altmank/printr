/**
 * Values handed to the next Quick print of a template: "Edit first" from a preset, History or the print sheet opens
 * Quick print pre-filled. The screen takes it once (`usePrefill`), so a later visit starts from the last values again.
 */
import type { FieldValues } from '@p1l/core';
import { useEffect, useMemo, useSyncExternalStore } from 'react';

export interface Prefill {
  readonly templateId: string;
  readonly values: FieldValues;
  /** Stock option value (`roll:<id>`, `size:50x80`) to pick. */
  readonly stockKey?: string | undefined;
}

let pending: (Prefill & { readonly seq: number }) | null = null;
let seq = 0;
const listeners = new Set<() => void>();

export function prefillQuickPrint(p: Prefill): void {
  pending = { ...p, seq: ++seq };
  listeners.forEach((l) => l());
}

const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => void listeners.delete(cb);
};
const getSeq = () => seq;

/**
 * The prefill waiting for this template, with a `seq` to key the form by (a new prefill for the same template remounts
 * it). Taken after the first render: it stays for this screen, but the next visit doesn't see it.
 */
export function usePrefill(templateId: string): (Prefill & { readonly seq: number }) | undefined {
  const n = useSyncExternalStore(subscribe, getSeq, getSeq);
  const pf = useMemo(() => (pending?.templateId === templateId ? pending : undefined), [templateId, n]);
  useEffect(() => {
    if (pf && pending === pf) pending = null; // quietly: this screen keeps its copy
  }, [pf]);
  return pf;
}
