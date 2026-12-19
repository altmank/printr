/**
 * Copy/paste of elements as JSON text `{"p1l":"elements/1","elements":[...]}`. Copied elements are absolute in label
 * coordinates (zone placement and parent groups are resolved), so they paste the same anywhere.
 */
import { Element as ElementSchema, type Box, type Element, type Template } from '@p1l/core';
import { addElements } from './commands';
import { boxOf, layoutDoc } from './geometry';
import { reframe, shiftElement, topmost } from './ops';
import type { EditorStore } from './store';
import { locate } from './tree';
import { isZoneSel } from './types';

const FORMAT = 'elements/1';
const PASTE_OFFSET = 8;

/** Selected elements (zones ignored, children of selected groups folded in) in draw order, as clipboard JSON. */
export function serialize(doc: Template, ids: readonly string[]): string {
  const order = new Map(layoutDoc(doc).elements.map((e, i) => [e.id, i]));
  const picked = topmost(doc, ids.filter((id) => !isZoneSel(id))).sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
  const elements: Element[] = [];
  for (const id of picked) {
    const l = locate(doc, id);
    if (!l) continue;
    const copy = structuredClone(l.el);
    const box = boxOf(doc, id);
    if (box && (l.parentId !== null || l.el.zone !== undefined)) reframe(doc, copy, box, { x: 0, y: 0 });
    elements.push(copy);
  }
  return JSON.stringify({ p1l: FORMAT, elements });
}

/** Elements from clipboard text, or null if it isn't valid p1l clipboard JSON. */
export function parse(text: string): Element[] | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof data !== 'object' || data === null) return null;
  const { p1l, elements } = data as { p1l?: unknown; elements?: unknown };
  if (p1l !== FORMAT || !Array.isArray(elements)) return null;
  const out: Element[] = [];
  for (const e of elements) {
    const r = ElementSchema.safeParse(e);
    if (!r.success) return null;
    out.push(r.data);
  }
  return out;
}

/** The last copy made in this app: Android's WebView refuses clipboard reads, so paste falls back to it. */
let lastCopy: string | null = null;

export async function copySelection(store: EditorStore): Promise<void> {
  const { doc, selection } = store.getState();
  if (!selection.some((id) => !isZoneSel(id))) return;
  lastCopy = serialize(doc, selection);
  await navigator.clipboard.writeText(lastCopy).catch(() => undefined);
}

/**
 * Paste from the system clipboard, or from this app's last copy when the clipboard can't be read (Android WebView
 * denies reads) or holds no elements. False if there was nothing to paste.
 */
export async function pasteFromClipboard(store: EditorStore): Promise<boolean> {
  const text = await navigator.clipboard.readText().catch(() => null);
  if (text !== null && pasteText(store, text)) return true;
  return lastCopy !== null && pasteText(store, lastCopy);
}

const boxKey = (type: string, b: Box): string => `${type}:${b.x},${b.y},${b.w},${b.h}`;

/**
 * Paste clipboard text as new top-level elements (fresh ids, selected). If they would land exactly on existing
 * elements (paste in place twice, paste after copy), they move +8 dots until they don't. False if not clipboard JSON.
 */
export function pasteText(store: EditorStore, text: string): boolean {
  const els = parse(text);
  if (!els || els.length === 0) return false;
  const doc = store.getState().doc;
  const taken = new Set(layoutDoc(doc).elements.filter((e) => e.owner === undefined).map((e) => boxKey(e.type, e.box)));
  let placed = els;
  for (let n = 0; n < 64; n++) {
    const probe: Template = { ...doc, elements: placed };
    const clash = layoutDoc(probe).elements.some((e) => e.ancestors.length === 0 && e.owner === undefined && taken.has(boxKey(e.type, e.box)));
    if (!clash) break;
    placed = placed.map((e) => {
      const c = structuredClone(e);
      shiftElement(c, PASTE_OFFSET, PASTE_OFFSET);
      return c;
    });
  }
  addElements(store, placed, 'Paste');
  return true;
}
