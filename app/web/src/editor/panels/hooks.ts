import type { Element, Zone } from '@p1l/core';
import { useCallback, useMemo } from 'react';
import { update } from '../model/commands';
import { useEditor, useEditorStore } from '../model/context';
import { findElement } from '../model/tree';
import { isZoneSel, zoneIdOf } from '../model/types';

export interface SelectionInfo {
  /** Selected elements (zones excluded), in selection order. */
  els: Element[];
  /** Selected zones, in selection order. */
  zones: Zone[];
  /** Raw selection ids (zones as `zone:<id>`). */
  ids: readonly string[];
}

/** The resolved selection. Recomputed only when the document or the selection changes. */
export function useSelectionInfo(): SelectionInfo {
  const doc = useEditor((s) => s.doc);
  const ids = useEditor((s) => s.selection);
  return useMemo(() => {
    const els: Element[] = [];
    const zones: Zone[] = [];
    for (const id of ids) {
      if (isZoneSel(id)) {
        const z = doc.zones?.find((zz) => zz.id === zoneIdOf(id));
        // Template zones are overrides (partial); the inspector only edits complete ones.
        if (z && z.x !== undefined && z.y !== undefined && z.w !== undefined && z.h !== undefined) zones.push(z as Zone);
      } else {
        const el = findElement(doc, id);
        if (el) els.push(el);
      }
    }
    return { els, zones, ids };
  }, [doc, ids]);
}

/**
 * Patch the given ids. Each call site passes a stable `key` (the property name): repeated changes to the same key
 * (scrubs, arrow-key steps, typing) coalesce into one undo step until the burst ends (pointer-up, blur, Enter).
 */
export function usePatch(ids: readonly string[]) {
  const store = useEditorStore();
  return useCallback(
    (patch: Record<string, unknown>, key: string, label?: string) => {
      update(store, ids, patch, { coalesce: `inspector:${key}:${ids.join(',')}`, ...(label ? { label } : {}) });
    },
    [store, ids],
  );
}
