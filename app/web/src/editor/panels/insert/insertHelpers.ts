/** Pure helpers for the insert panel. */
import type { Layout, Zone } from '@p1l/core';

/** dataTransfer type a canvas drop target reads; the value is an `InsertKind`. */
export const INSERT_MIME = 'application/x-p1l-insert';

/** Layouts made for the given media size key (all of them when the size is unknown), sorted by name. */
export function layoutsFor(layouts: ReadonlyMap<string, Layout>, size: string | undefined): [string, Layout][] {
  return [...layouts.entries()]
    .filter(([, l]) => size === undefined || l.media.size === undefined || l.media.size === size)
    .sort(([, a], [, b]) => a.name.localeCompare(b.name));
}

/** A layout's zones merged into the document's: same id = replaced (elements in it follow), others kept. */
export function applyLayoutZones(current: readonly Zone[] | undefined, incoming: readonly Zone[]): Zone[] {
  const ids = new Set(incoming.map((z) => z.id));
  return [...(current ?? []).filter((z) => !ids.has(z.id)), ...incoming.map((z) => structuredClone(z))];
}
