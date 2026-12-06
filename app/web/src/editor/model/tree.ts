/** Element tree helpers: elements nest only inside `group.children`. Zones live in `doc.zones`. */
import type { Element, Template } from '@p1l/core';
import { zoneSel } from './types';

export interface Located {
  el: Element;
  /** The array that holds it (doc.elements or a group's children). */
  siblings: Element[];
  index: number;
  /** Parent group id, or null at top level. */
  parentId: string | null;
}

/** Depth-first walk over every element (groups before their children). Return false to stop. */
export function walk(els: readonly Element[], fn: (el: Element, parentId: string | null) => boolean | void, parentId: string | null = null): boolean {
  for (const el of els) {
    if (fn(el, parentId) === false) return false;
    if (el.type === 'group' && !walk(el.children, fn, el.id)) return false;
  }
  return true;
}

/** Find an element by id anywhere in the tree. Works on immer drafts too. */
export function locate(doc: Pick<Template, 'elements'>, id: string): Located | undefined {
  const rec = (siblings: Element[], parentId: string | null): Located | undefined => {
    for (let i = 0; i < siblings.length; i++) {
      const el = siblings[i];
      if (!el) continue;
      if (el.id === id) return { el, siblings, index: i, parentId };
      if (el.type === 'group') {
        const hit = rec(el.children, el.id);
        if (hit) return hit;
      }
    }
    return undefined;
  };
  return rec(doc.elements, null);
}

export function findElement(doc: Pick<Template, 'elements'>, id: string): Element | undefined {
  return locate(doc, id)?.el;
}

/** Every selectable id: element ids plus `zone:<id>` for the template's own zones. */
export function collectIds(doc: Pick<Template, 'elements' | 'zones'>): Set<string> {
  const ids = new Set<string>();
  walk(doc.elements, (el) => {
    ids.add(el.id);
  });
  for (const z of doc.zones ?? []) ids.add(zoneSel(z.id));
  return ids;
}

/** A fresh id `<prefix><n>` that is not used anywhere in the doc (elements, zones, fields). */
export function uniqueId(doc: Pick<Template, 'elements' | 'zones' | 'fields'>, prefix: string, taken: Set<string> = new Set()): string {
  const used = new Set<string>(taken);
  walk(doc.elements, (el) => {
    used.add(el.id);
  });
  for (const z of doc.zones ?? []) used.add(z.id);
  for (const f of doc.fields ?? []) used.add(f.id);
  const base = /^[A-Za-z]/.test(prefix) ? prefix : `e${prefix}`;
  for (let n = 1; ; n++) {
    const id = `${base}${n}`;
    if (!used.has(id)) {
      taken.add(id);
      return id;
    }
  }
}
