/** Pure helpers for the layers panel: display rows (top-most first) and drop targets → moveLayer arguments. */
import type { Element, Template } from '@p1l/core';
import { TYPE_LABELS } from '../inspector/kinds';

export interface LayerRow {
  el: Element;
  depth: number;
  parentId: string | null;
  /** Index in the parent's array (doc order: 0 = bottom-most). */
  index: number;
}

/** Rows in display order (top-most first), descending into expanded groups. */
export function layerRows(els: readonly Element[], expanded: ReadonlySet<string>, depth = 0, parentId: string | null = null): LayerRow[] {
  const rows: LayerRow[] = [];
  for (let i = els.length - 1; i >= 0; i--) {
    const el = els[i];
    if (!el) continue;
    rows.push({ el, depth, parentId, index: i });
    if (el.type === 'group' && expanded.has(el.id)) rows.push(...layerRows(el.children, expanded, depth + 1, el.id));
  }
  return rows;
}

export type DropPos = 'before' | 'after' | 'inside';

/**
 * Where a drop lands, as `moveLayer(parentId, index)`. moveLayer removes the dragged element first, then inserts
 * at `index`, so a move later within the same parent shifts down by one. `before` = shown above the target = in
 * front of it in z order.
 */
export function dropTarget(
  target: LayerRow,
  pos: DropPos,
  from: { parentId: string | null; index: number },
): { parentId: string | null; index: number } {
  if (pos === 'inside' && target.el.type === 'group') {
    const n = target.el.children.length;
    return { parentId: target.el.id, index: from.parentId === target.el.id ? n - 1 : n };
  }
  const raw = pos === 'before' ? target.index + 1 : target.index;
  const index = from.parentId === target.parentId && from.index < raw ? raw - 1 : raw;
  return { parentId: target.parentId, index };
}

/** True when `id` is `ancestorId` or nested inside it (a group can't be dropped into itself). */
export function isWithin(doc: Pick<Template, 'elements'>, id: string, ancestorId: string): boolean {
  if (id === ancestorId) return true;
  const find = (els: readonly Element[]): Element | undefined => {
    for (const e of els) {
      if (e.id === ancestorId) return e;
      if (e.type === 'group') {
        const hit = find(e.children);
        if (hit) return hit;
      }
    }
    return undefined;
  };
  const anc = find(doc.elements);
  if (!anc || anc.type !== 'group') return false;
  const inside = (els: readonly Element[]): boolean => els.some((e) => e.id === id || (e.type === 'group' && inside(e.children)));
  return inside(anc.children);
}

/** Display name: the element's own name, else something recognisable from its content. */
export function layerName(el: Element): string {
  if (el.name) return el.name;
  switch (el.type) {
    case 'text': {
      const t = el.text.replace(/\s+/g, ' ').trim();
      return t ? (t.length > 28 ? `${t.slice(0, 27)}…` : t) : 'Empty text';
    }
    case 'icon':
      return el.icon.split(':')[1] ?? el.icon;
    case 'component':
      return el.ref.split('/').at(-1) ?? el.ref;
    default:
      return TYPE_LABELS[el.type];
  }
}
