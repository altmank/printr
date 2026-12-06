import type { FieldValue } from '@p1l/core';
import type { EditorStore } from '@/editor/model/store';

/**
 * The designer registers its live document here while it is mounted, so app-level services (the Agent link host,
 * the window title, "unsaved changes" prompts) can read and edit it without importing editor internals.
 * The editor calls `setOpenDesigner(handle)` on mount and `setOpenDesigner(null)` on unmount.
 */
export interface OpenDesignerHandle {
  /** Saved-label id, or null for an unsaved new label. */
  readonly labelId: string | null;
  readonly store: EditorStore;
  /** Preview ("try") values for fields. */
  getValues(): Readonly<Record<string, FieldValue>>;
  setValues(values: Readonly<Record<string, FieldValue>>): void;
  /** True while there are changes autosave hasn't written yet. */
  isDirty(): boolean;
}

let current: OpenDesignerHandle | null = null;
const listeners = new Set<() => void>();

export function setOpenDesigner(handle: OpenDesignerHandle | null): void {
  current = handle;
  listeners.forEach((l) => l());
}

export function getOpenDesigner(): OpenDesignerHandle | null {
  return current;
}

/** Fires when a designer opens/closes. Subscribe to `handle.store` for document changes. */
export function onOpenDesignerChange(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
