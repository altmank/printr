/** Small element operations shared by commands and clipboard. They mutate plain objects or immer drafts. */
import type { Element, Template } from '@p1l/core';
import { lineStroke, type Box } from './geometry';
import { collectIds, locate, uniqueId, walk } from './tree';

const bag = (o: object): Record<string, unknown> => o as Record<string, unknown>;

/** Shallow merge; an `undefined` value deletes the key. */
export function assignProps(target: object, patch: Readonly<Record<string, unknown>>): void {
  const t = bag(target);
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) delete t[k];
    else t[k] = v;
  }
}

/** Move in the element's own frame: line points, otherwise x/y (absolute offset or zone/stack nudge). */
export function shiftElement(el: Element, dx: number, dy: number): void {
  if (el.type === 'line') {
    el.x1 += dx;
    el.x2 += dx;
    el.y1 += dy;
    el.y2 += dy;
    return;
  }
  if (dx !== 0) el.x = (el.x ?? 0) + dx;
  if (dy !== 0) el.y = (el.y ?? 0) + dy;
}

/**
 * Make `el` absolutely placed in a frame whose top-left is `origin` (label dots), keeping its laid-out label box
 * `box`. Drops zone placement. Used for group/ungroup, layer moves, zone removal and copying.
 */
export function reframe(doc: Pick<Template, 'defaults'>, el: Element, box: Box, origin: { x: number; y: number }): void {
  delete el.zone;
  if (el.type === 'line') {
    const s = lineStroke(doc, el);
    const dx = box.x + s / 2 - Math.min(el.x1, el.x2) - origin.x;
    const dy = box.y + s / 2 - Math.min(el.y1, el.y2) - origin.y;
    shiftElement(el, dx, dy);
    return;
  }
  delete el.anchor;
  el.x = box.x - origin.x;
  el.y = box.y - origin.y;
  // A collapsed (hidden, stacked) element reports a 0×0 box: keep its own size then.
  if (box.w > 0) el.w = box.w;
  if (box.h > 0) el.h = box.h;
}

/**
 * Deep copies with ids that are free in `doc` (an id is kept when it is unused, otherwise re-uniqued from its
 * letter prefix). Every descendant of a group gets the same treatment.
 */
export function withFreshIds(els: readonly Element[], doc: Pick<Template, 'elements' | 'zones' | 'fields'>, taken: Set<string> = new Set()): Element[] {
  const used = collectIds(doc);
  for (const f of doc.fields ?? []) used.add(f.id);
  for (const z of doc.zones ?? []) used.add(z.id);
  const copies = els.map((e) => structuredClone(e));
  walk(copies, (e) => {
    if (used.has(e.id) || taken.has(e.id)) e.id = uniqueId(doc, e.id.replace(/\d+$/, ''), taken);
    else taken.add(e.id);
  });
  return copies;
}

/** Drop ids whose ancestor group is also listed. */
export function topmost(doc: Pick<Template, 'elements'>, ids: readonly string[]): string[] {
  const set = new Set(ids);
  return ids.filter((id) => {
    let p = locate(doc, id)?.parentId ?? null;
    while (p !== null) {
      if (set.has(p)) return false;
      p = locate(doc, p)?.parentId ?? null;
    }
    return true;
  });
}
