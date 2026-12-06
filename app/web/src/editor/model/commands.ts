/**
 * Editor commands: every document change the UI makes. Each mutating command is exactly one `store.transact`
 * (one undo step). Locked elements are skipped by move/delete/align/rotate; zones are addressed as `zone:<id>`.
 */
import {
  anchorBox, resolveMedia, ShapeKind as ShapeKindSchema, type Element, type Field, type GroupElement, type ImageElement, type Insets,
  type ShapeKind, type Template, type ZoneCoord, type ZoneOverride,
} from '@p1l/core';
import { boxOf, labelSize, layoutDoc, roundBox, safeBox, selectionBounds, type Box } from './geometry';
import { renameRefsIn } from './fieldRefs';
import { assignProps, reframe, shiftElement, topmost, withFreshIds } from './ops';
import type { EditorStore } from './store';
import { findElement, locate, uniqueId, walk } from './tree';
import { isZoneSel, zoneIdOf, zoneSel } from './types';

// ── helpers ──────────────────────────────────────────────────────────────────────────────────────────────

const ORIGIN = { x: 0, y: 0 } as const;

function isLocked(doc: Template, id: string): boolean {
  const l = locate(doc, id);
  if (!l) return false;
  if (l.el.locked) return true;
  return l.parentId !== null && isLocked(doc, l.parentId);
}

const elementIds = (ids: readonly string[]): string[] => ids.filter((id) => !isZoneSel(id));
const zoneIds = (ids: readonly string[]): string[] => ids.filter(isZoneSel).map(zoneIdOf);

/**
 * Ids that a move/align really shifts: zones, plus unlocked topmost elements that don't already ride along with a
 * moving zone or group.
 */
function movable(doc: Template, ids: readonly string[]): string[] {
  const zones = new Set(zoneIds(ids));
  const els = topmost(doc, elementIds(ids)).filter((id) => {
    if (isLocked(doc, id)) return false;
    const l = locate(doc, id);
    return !(l && l.parentId === null && l.el.zone !== undefined && zones.has(l.el.zone));
  });
  return [...[...zones].map(zoneSel), ...els];
}

function zoneEntry(d: Template, zid: string): ZoneOverride | undefined {
  return d.zones?.find((z) => z.id === zid);
}

/** The zone override to edit; a zone that only comes from a layout preset gets an override entry. */
function editableZone(d: Template, before: Template, zid: string): ZoneOverride | undefined {
  const hit = zoneEntry(d, zid);
  if (hit) return hit;
  if (!layoutDoc(before).zones.some((z) => z.id === zid)) return undefined;
  (d.zones ??= []).push({ id: zid });
  return zoneEntry(d, zid);
}

/** One axis of a zone: keep the keys (and units: dots or percent) it already uses; at least two of the three. */
function writeZoneAxis(z: ZoneOverride, keys: readonly ['x' | 'y', 'w' | 'h', 'right' | 'bottom'], start: number, size: number, total: number): void {
  const [sk, zk, ek] = keys;
  const values = { [sk]: start, [zk]: size, [ek]: total - start - size };
  const unit = (old: ZoneCoord | undefined, v: number): ZoneCoord =>
    typeof old === 'string' && total > 0 ? `${Math.round((v / total) * 10000) / 100}%` : v;
  const present = keys.filter((k) => z[k] !== undefined);
  const write = present.length >= 2 ? present : [...new Set([...present, sk, zk])].slice(0, Math.max(2, present.length));
  for (const k of write) z[k] = unit(z[k], values[k] ?? 0);
}

/** Write a zone's geometry so it resolves to `b` on a canvas of `canvas` dots. */
function writeZoneBox(z: ZoneOverride, b: Box, canvas: { w: number; h: number }): void {
  writeZoneAxis(z, ['x', 'w', 'right'], b.x, b.w, canvas.w);
  writeZoneAxis(z, ['y', 'h', 'bottom'], b.y, b.h, canvas.h);
}

/** Shift one selection id (element or `zone:<id>`) by dx/dy. `before` = the doc before the transaction. */
function shiftId(d: Template, before: Template, id: string, dx: number, dy: number): void {
  if (isZoneSel(id)) {
    const b = boxOf(before, id);
    const z = editableZone(d, before, zoneIdOf(id));
    if (z && b) writeZoneBox(z, { ...b, x: b.x + dx, y: b.y + dy }, labelSize(before));
    return;
  }
  const el = findElement(d, id);
  if (!el) return;
  shiftElement(el, dx, dy);
  wholeDots(el);
}

/**
 * Put an element's own coordinates on whole dots (the printer has no half dots). Every move and resize ends here, so
 * fractional offsets (centring on an odd-sized box, equal gaps, rotated resizes) never reach the document.
 */
function wholeDots(el: Element): void {
  if (el.type === 'line') {
    el.x1 = Math.round(el.x1);
    el.y1 = Math.round(el.y1);
    el.x2 = Math.round(el.x2);
    el.y2 = Math.round(el.y2);
    return;
  }
  if (el.x !== undefined) el.x = Math.round(el.x);
  if (el.y !== undefined) el.y = Math.round(el.y);
  if (el.w !== undefined) el.w = Math.max(1, Math.round(el.w));
  if (el.h !== undefined) el.h = Math.max(1, Math.round(el.h));
}

function childrenOf(d: Template, parentId: string | null): Element[] | undefined {
  if (parentId === null) return d.elements;
  const p = findElement(d, parentId);
  return p?.type === 'group' ? p.children : undefined;
}

/** Top-left of the frame an element's x/y are measured from: its parent group's box, or the label. */
function frameOrigin(doc: Template, parentId: string | null): { x: number; y: number } {
  return parentId === null ? ORIGIN : (boxOf(doc, parentId) ?? ORIGIN);
}

const setOrDelete = (el: { x?: number | undefined; y?: number | undefined }, k: 'x' | 'y', v: number): void => {
  if (v === 0) delete el[k];
  else el[k] = v;
};

/** Element ops need the zone the element is placed in (top level only, like core layout). */
function zoneOf(doc: Template, id: string): { content: Box; stacked: boolean } | undefined {
  const l = locate(doc, id);
  if (!l || l.parentId !== null || l.el.zone === undefined) return undefined;
  const zid = l.el.zone;
  const z = layoutDoc(doc).zones.find((zz) => zz.id === zid);
  return z ? { content: z.content, stacked: z.stack !== undefined } : undefined;
}

function scaleInGroup(el: Element, sx: number, sy: number): void {
  if (el.type === 'line') {
    el.x1 *= sx;
    el.x2 *= sx;
    el.y1 *= sy;
    el.y2 *= sy;
  } else {
    if (el.x !== undefined) el.x *= sx;
    if (el.y !== undefined) el.y *= sy;
    if (el.w !== undefined) el.w *= sx;
    if (el.h !== undefined) el.h *= sy;
    if (el.type === 'group') for (const c of el.children) scaleInGroup(c, sx, sy);
  }
  wholeDots(el);
}

/** Edit `el` (a draft) so that its laid-out box goes from `cur` to `target`. */
function placeBox(doc: Template, id: string, el: Element, cur: Box, target: Box): void {
  if (el.type === 'line') {
    const s = el.stroke ?? doc.defaults?.stroke ?? 2;
    const mapAxis = (a1: number, a2: number, curPos: number, targetPos: number, curLen: number, targetLen: number): [number, number] => {
      const min = Math.min(a1, a2);
      const oldLen = curLen - s;
      const newLen = Math.max(0, targetLen - s);
      const newMin = min + (targetPos - curPos);
      const map = (a: number) => (oldLen === 0 ? newMin + newLen / 2 : newMin + ((a - min) * newLen) / oldLen);
      return [map(a1), map(a2)];
    };
    [el.x1, el.x2] = mapAxis(el.x1, el.x2, cur.x, target.x, cur.w, target.w);
    [el.y1, el.y2] = mapAxis(el.y1, el.y2, cur.y, target.y, cur.h, target.h);
    return;
  }
  if (el.type === 'group' && !el.stack && (cur.w !== target.w || cur.h !== target.h)) {
    const sx = cur.w === 0 ? 1 : target.w / cur.w;
    const sy = cur.h === 0 ? 1 : target.h / cur.h;
    for (const c of el.children) scaleInGroup(c, sx, sy);
    if (el.w !== undefined) el.w = target.w;
    if (el.h !== undefined) el.h = target.h;
  } else {
    el.w = target.w;
    el.h = target.h;
  }
  const zone = zoneOf(doc, id);
  if (zone && !zone.stacked) {
    const base = anchorBox(zone.content, target.w, target.h, el.anchor);
    setOrDelete(el, 'x', target.x - base.x);
    setOrDelete(el, 'y', target.y - base.y);
    return;
  }
  setOrDelete(el, 'x', (el.x ?? 0) + target.x - cur.x);
  setOrDelete(el, 'y', (el.y ?? 0) + target.y - cur.y);
}

/** Remove a zone; its elements become absolute boxes at their current laid-out position. */
function dropZone(d: Template, before: Template, zid: string): void {
  for (const el of d.elements) {
    if (el.zone !== zid) continue;
    const b = boxOf(before, el.id);
    if (b) reframe(before, el, b, ORIGIN);
    else delete el.zone;
  }
  const i = d.zones?.findIndex((z) => z.id === zid) ?? -1;
  if (i >= 0) d.zones?.splice(i, 1);
}

const count = (n: number, one: string, many = `${one}s`): string => (n === 1 ? one : `${n} ${many}`);

// ── insert ───────────────────────────────────────────────────────────────────────────────────────────────

export type InsertKind = 'text' | 'rect' | 'ellipse' | 'line' | 'qr' | 'barcode' | 'zone' | `shape:${ShapeKind}`;

const BASE_KINDS: readonly string[] = ['text', 'rect', 'ellipse', 'line', 'qr', 'barcode', 'zone'];

/** An `InsertKind` from untrusted text (drag data), else undefined. */
export function parseInsertKind(value: string): InsertKind | undefined {
  if (BASE_KINDS.includes(value)) return value as InsertKind;
  if (!value.startsWith('shape:')) return undefined;
  const shape = ShapeKindSchema.safeParse(value.slice('shape:'.length));
  return shape.success ? `shape:${shape.data}` : undefined;
}

function centreOf(doc: Template, at: { x: number; y: number } | undefined): { x: number; y: number } {
  if (at) return at;
  const { w, h } = labelSize(doc);
  return { x: w / 2, y: h / 2 };
}

/** Top-left of a w×h box centred at `at` (default label centre), whole dots. */
function centred(doc: Template, at: { x: number; y: number } | undefined, w: number, h: number): { x: number; y: number } {
  const c = centreOf(doc, at);
  const { w: W, h: H } = labelSize(doc);
  // Kept on the label (a drop near an edge still lands fully inside when it fits).
  const clamp = (v: number, size: number, max: number) => Math.round(Math.min(Math.max(v, 0), Math.max(0, max - size)));
  return { x: clamp(c.x - w / 2, w, W), y: clamp(c.y - h / 2, h, H) };
}

function insertOne(store: EditorStore, prefix: string, label: string, make: (id: string) => Element): string {
  const id = uniqueId(store.getState().doc, prefix);
  const el = make(id);
  store.transact(label, (d) => {
    d.elements.push(el);
  }, { select: [id] });
  return id;
}

type BoxSpec = { w: number; h: number; label: string; prefix: string; make: (id: string, b: Box) => Element };

function boxSpec(kind: Exclude<InsertKind, 'zone' | 'line'>): BoxSpec {
  switch (kind) {
    case 'text':
      return { w: 128, h: 40, label: 'Add text', prefix: 'text', make: (id, b) => ({ id, type: 'text', text: 'Text', size: 32, fit: 'shrink', ...b }) };
    case 'rect':
      return { w: 120, h: 72, label: 'Add rectangle', prefix: 'rect', make: (id, b) => ({ id, type: 'rect', stroke: 3, ...b }) };
    case 'ellipse':
      return { w: 96, h: 72, label: 'Add ellipse', prefix: 'ellipse', make: (id, b) => ({ id, type: 'ellipse', stroke: 3, ...b }) };
    case 'qr':
      return { w: 96, h: 96, label: 'Add QR code', prefix: 'qr', make: (id, b) => ({ id, type: 'qr', data: 'https://example.com', ecc: 'M', ...b }) };
    case 'barcode':
      return {
        w: 192, h: 64, label: 'Add barcode', prefix: 'barcode',
        make: (id, b) => ({ id, type: 'barcode', format: 'code128', data: '12345678', showText: true, ...b }),
      };
    default: {
      const shape = kind.slice('shape:'.length) as ShapeKind;
      const wide = shape === 'arrow' || shape === 'chevron';
      const small = shape === 'checkbox';
      return {
        w: wide ? 120 : small ? 48 : 96, h: wide ? 56 : small ? 48 : 96, label: 'Add shape', prefix: shape,
        make: (id, b) => ({ id, type: 'shape', shape, stroke: 3, ...b }),
      };
    }
  }
}

/**
 * Insert an element with sensible defaults, centred at `at` (default: label centre), and select it. Returns the
 * selection id: the element id, or `zone:<id>` for `zone`.
 */
export function insertElement(store: EditorStore, kind: InsertKind, at?: { x: number; y: number }): string {
  const doc = store.getState().doc;
  const { w: W, h: H } = labelSize(doc);
  if (kind === 'zone') {
    const w = Math.round(W / 2);
    const h = Math.round(H / 2);
    return zoneSel(addZone(store, { ...centred(doc, at, w, h), w, h }));
  }
  if (kind === 'line') {
    const c = centreOf(doc, at);
    const half = Math.round(Math.min(160, W * 0.4) / 2);
    const x = Math.round(c.x);
    const y = Math.round(c.y);
    return insertOne(store, 'line', 'Add line', (id) => ({ id, type: 'line', x1: x - half, y1: y, x2: x + half, y2: y, stroke: 3 }));
  }
  const spec = boxSpec(kind);
  const w = Math.min(spec.w, W);
  const h = Math.min(spec.h, H);
  return insertOne(store, spec.prefix, spec.label, (id) => spec.make(id, { ...centred(doc, at, w, h), w, h }));
}

export function insertIcon(store: EditorStore, icon: string, at?: { x: number; y: number }): string {
  const p = centred(store.getState().doc, at, 64, 64);
  return insertOne(store, 'icon', 'Add icon', (id) => ({ id, type: 'icon', icon, ...p, w: 64, h: 64 }));
}

/** Insert an image fitted into ~60 % of the label, keeping its aspect ratio. */
export function insertImage(
  store: EditorStore, patch: Partial<ImageElement> & { src: string }, natural: { w: number; h: number }, at?: { x: number; y: number },
): string {
  const doc = store.getState().doc;
  const { w: W, h: H } = labelSize(doc);
  const nw = natural.w > 0 ? natural.w : 1;
  const nh = natural.h > 0 ? natural.h : 1;
  const k = Math.min((0.6 * W) / nw, (0.6 * H) / nh);
  const w = Math.max(1, Math.round(nw * k));
  const h = Math.max(1, Math.round(nh * k));
  const p = centred(doc, at, w, h);
  return insertOne(store, 'image', 'Add image', (id) => ({ ...patch, id, type: 'image', ...p, w, h }));
}

export function insertComponent(store: EditorStore, ref: string, size: { w: number; h: number }, at?: { x: number; y: number }): string {
  const p = centred(store.getState().doc, at, size.w, size.h);
  const prefix = ref.split('/').pop() ?? 'component';
  return insertOne(store, prefix, 'Add component', (id) => ({ id, type: 'component', ref, ...p, w: size.w, h: size.h }));
}

/** Add elements at the top level (ids re-uniqued against the doc, descendants included) and select them. */
export function addElements(store: EditorStore, els: readonly Element[], label = 'Add'): string[] {
  const copies = withFreshIds(els, store.getState().doc);
  const ids = copies.map((c) => c.id);
  store.transact(label, (d) => {
    d.elements.push(...copies);
  }, { select: ids });
  return ids;
}

// ── delete / duplicate ───────────────────────────────────────────────────────────────────────────────────

export function deleteSelection(store: EditorStore): void {
  const { doc, selection } = store.getState();
  const zones = zoneIds(selection);
  const els = topmost(doc, elementIds(selection)).filter((id) => !isLocked(doc, id));
  const n = zones.length + els.length;
  if (n === 0) return;
  store.transact(`Delete ${count(n, 'element')}`, (d) => {
    for (const id of els) {
      const l = locate(d, id);
      l?.siblings.splice(l.index, 1);
    }
    for (const zid of zones) dropZone(d, doc, zid);
  }, { select: [] });
}

export function duplicateSelection(store: EditorStore, offset = 8): void {
  const { doc, selection } = store.getState();
  const taken = new Set<string>();
  const copies: { after: string; el: Element }[] = [];
  for (const id of topmost(doc, elementIds(selection))) {
    const src = findElement(doc, id);
    if (!src) continue;
    const [el] = withFreshIds([src], doc, taken);
    if (!el) continue;
    shiftElement(el, offset, offset);
    delete el.locked;
    copies.push({ after: id, el });
  }
  const zoneCopies: ZoneOverride[] = [];
  for (const zid of zoneIds(selection)) {
    const src = zoneEntry(doc, zid);
    const b = boxOf(doc, zoneSel(zid));
    if (!src || !b) continue;
    const z: ZoneOverride = { ...structuredClone(src), id: uniqueId(doc, zid.replace(/\d+$/, ''), taken) };
    writeZoneBox(z, { ...b, x: b.x + offset, y: b.y + offset }, labelSize(doc));
    zoneCopies.push(z);
  }
  if (copies.length + zoneCopies.length === 0) return;
  store.transact('Duplicate', (d) => {
    for (const c of copies) {
      const l = locate(d, c.after);
      l?.siblings.splice(l.index + 1, 0, c.el);
    }
    if (zoneCopies.length) (d.zones ??= []).push(...zoneCopies);
  }, { select: [...copies.map((c) => c.el.id), ...zoneCopies.map((z) => zoneSel(z.id))] });
}

// ── move / resize / edit ─────────────────────────────────────────────────────────────────────────────────

/** Move elements and zones (`zone:<id>`) by dx/dy. Locked ids are skipped. Pass `coalesce` for drags. */
export function moveBy(store: EditorStore, ids: readonly string[], dx: number, dy: number, opts: { coalesce?: string } = {}): void {
  const doc = store.getState().doc;
  const targets = movable(doc, ids);
  if (targets.length === 0 || (dx === 0 && dy === 0)) return;
  store.transact('Move', (d) => {
    for (const id of targets) shiftId(d, doc, id, dx, dy);
  }, { coalesce: opts.coalesce });
}

/**
 * Resize/move so the laid-out box equals `box` rounded to whole dots (zone anchor and parent group offset handled).
 * Elements' own coordinates are whole dots afterwards too.
 */
export function setBox(store: EditorStore, id: string, box: Box, opts: { coalesce?: string } = {}): void {
  const doc = store.getState().doc;
  const target = roundBox(box);
  if (isZoneSel(id)) {
    store.transact('Resize zone', (d) => {
      const z = editableZone(d, doc, zoneIdOf(id));
      if (z) writeZoneBox(z, target, labelSize(doc));
    }, { coalesce: opts.coalesce });
    return;
  }
  const cur = boxOf(doc, id);
  if (!cur || isLocked(doc, id)) return;
  store.transact('Resize', (d) => {
    const el = findElement(d, id);
    if (!el) return;
    placeBox(doc, id, el, cur, target);
    wholeDots(el);
  }, { coalesce: opts.coalesce });
}

/** Shallow-merge props into each element or zone (`undefined` deletes a key). */
export function update(
  store: EditorStore, ids: readonly string[], patch: Readonly<Record<string, unknown>>, opts: { coalesce?: string; label?: string } = {},
): void {
  if (ids.length === 0) return;
  store.transact(opts.label ?? 'Edit', (d) => {
    for (const id of ids) {
      const target = isZoneSel(id) ? editableZone(d, store.getState().doc, zoneIdOf(id)) : findElement(d, id);
      if (target) assignProps(target, patch);
    }
  }, { coalesce: opts.coalesce });
}

export function rename(store: EditorStore, id: string, name: string): void {
  update(store, [id], { name: name.trim() === '' ? undefined : name }, { label: 'Rename' });
}

function setFlag(store: EditorStore, ids: readonly string[], key: 'locked' | 'hidden', on: boolean, label: string): void {
  const els = elementIds(ids);
  if (els.length === 0) return;
  store.transact(label, (d) => {
    for (const id of els) {
      const el = findElement(d, id);
      if (!el) continue;
      if (on) el[key] = true;
      else delete el[key];
    }
  });
}

export function setLocked(store: EditorStore, ids: readonly string[], locked: boolean): void {
  setFlag(store, ids, 'locked', locked, locked ? 'Lock' : 'Unlock');
}

export function setHidden(store: EditorStore, ids: readonly string[], hidden: boolean): void {
  setFlag(store, ids, 'hidden', hidden, hidden ? 'Hide' : 'Show');
}

// ── group ────────────────────────────────────────────────────────────────────────────────────────────────

/** Group ≥2 selected siblings at their bounds; children are re-based to group coordinates; z position kept. */
export function group(store: EditorStore): void {
  const { doc, selection } = store.getState();
  const ids = topmost(doc, elementIds(selection));
  if (ids.length < 2) return;
  const locs = ids.map((id) => locate(doc, id));
  const parentId = locs[0]?.parentId ?? null;
  if (locs.some((l) => !l || l.parentId !== parentId)) return;
  const items = ids
    .map((id, i) => ({ id, index: locs[i]?.index ?? 0, el: locs[i]?.el, box: boxOf(doc, id) }))
    .sort((a, b) => a.index - b.index);
  const boxes = items.map((it) => it.box).filter((b): b is Box => b !== undefined);
  const bounds = selectionBounds(doc, ids);
  if (!bounds || boxes.length !== items.length) return;
  const origin = frameOrigin(doc, parentId);
  const children = items.map((it) => {
    const c = structuredClone(it.el as Element);
    reframe(doc, c, it.box as Box, bounds);
    return c;
  });
  const gid = uniqueId(doc, 'group');
  const g: GroupElement = { id: gid, type: 'group', x: bounds.x - origin.x, y: bounds.y - origin.y, children };
  const top = items[items.length - 1]?.index ?? 0;
  store.transact('Group', (d) => {
    const sib = childrenOf(d, parentId);
    if (!sib) return;
    for (const it of [...items].reverse()) sib.splice(it.index, 1);
    sib.splice(top - (items.length - 1), 0, g);
  }, { select: [gid] });
}

/** Replace selected groups by their children, in place (coordinates re-based to the group's parent frame). */
export function ungroup(store: EditorStore): void {
  const { doc, selection } = store.getState();
  const groups = topmost(doc, elementIds(selection)).filter((id) => findElement(doc, id)?.type === 'group' && !isLocked(doc, id));
  if (groups.length === 0) return;
  const plan = groups.map((gid) => {
    const l = locate(doc, gid);
    const g = l?.el as GroupElement;
    const origin = frameOrigin(doc, l?.parentId ?? null);
    const gBox = boxOf(doc, gid) ?? { ...ORIGIN, w: 0, h: 0 };
    const children = g.children.map((c) => {
      const copy = structuredClone(c);
      const b = boxOf(doc, c.id);
      // Children of a hidden group are not laid out: shift by the group's offset instead.
      if (b) reframe(doc, copy, b, origin);
      else shiftElement(copy, gBox.x - origin.x, gBox.y - origin.y);
      return copy;
    });
    return { gid, children };
  });
  store.transact('Ungroup', (d) => {
    for (const p of plan) {
      const l = locate(d, p.gid);
      l?.siblings.splice(l.index, 1, ...p.children);
    }
  }, { select: plan.flatMap((p) => p.children.map((c) => c.id)) });
}

// ── align / distribute ───────────────────────────────────────────────────────────────────────────────────

export type AlignEdge = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom';

const ALIGN_LABEL: Record<AlignEdge, string> = {
  left: 'Align left', hcenter: 'Align centre', right: 'Align right', top: 'Align top', vcenter: 'Align middle', bottom: 'Align bottom',
};

/** One element → aligned to the label's safe box; several → to the selection bounds. */
export function align(store: EditorStore, edge: AlignEdge): void {
  const { doc, selection } = store.getState();
  const ref = selection.length === 1 ? safeBox(doc) : selectionBounds(doc, selection);
  if (!ref) return;
  const shifts = movable(doc, selection).flatMap((id) => {
    const b = boxOf(doc, id);
    if (!b) return [];
    const dx = edge === 'left' ? ref.x - b.x : edge === 'right' ? ref.x + ref.w - b.x - b.w : edge === 'hcenter' ? ref.x + ref.w / 2 - b.x - b.w / 2 : 0;
    const dy = edge === 'top' ? ref.y - b.y : edge === 'bottom' ? ref.y + ref.h - b.y - b.h : edge === 'vcenter' ? ref.y + ref.h / 2 - b.y - b.h / 2 : 0;
    return [{ id, dx, dy }];
  });
  store.transact(ALIGN_LABEL[edge], (d) => {
    for (const s of shifts) shiftId(d, doc, s.id, s.dx, s.dy);
  });
}

/** ≥3 items: keep the outermost two, give the rest equal gaps. */
export function distribute(store: EditorStore, axis: 'h' | 'v'): void {
  const { doc, selection } = store.getState();
  const canMove = new Set(movable(doc, selection));
  const items = [...zoneIds(selection).map(zoneSel), ...topmost(doc, elementIds(selection))]
    .flatMap((id) => {
      const b = boxOf(doc, id);
      return b ? [{ id, start: axis === 'h' ? b.x : b.y, size: axis === 'h' ? b.w : b.h }] : [];
    })
    .sort((a, b) => a.start - b.start);
  if (items.length < 3) return;
  const first = items[0]!;
  const last = items[items.length - 1]!;
  const total = items.reduce((a, it) => a + it.size, 0);
  const gap = (last.start + last.size - first.start - total) / (items.length - 1);
  let pos = first.start;
  const shifts: { id: string; d: number }[] = [];
  for (const it of items) {
    if (it !== first && it !== last && canMove.has(it.id)) shifts.push({ id: it.id, d: pos - it.start });
    pos += it.size + gap;
  }
  store.transact(axis === 'h' ? 'Distribute horizontally' : 'Distribute vertically', (d) => {
    for (const s of shifts) shiftId(d, doc, s.id, axis === 'h' ? s.d : 0, axis === 'v' ? s.d : 0);
  });
}

// ── order / layers / rotation ────────────────────────────────────────────────────────────────────────────

const REORDER_LABEL = { forward: 'Bring forward', backward: 'Send backward', front: 'Bring to front', back: 'Send to back' } as const;

export function reorder(store: EditorStore, how: 'forward' | 'backward' | 'front' | 'back'): void {
  const { doc, selection } = store.getState();
  const ids = topmost(doc, elementIds(selection));
  if (ids.length === 0) return;
  const parents = new Set(ids.map((id) => locate(doc, id)?.parentId ?? null));
  const chosen = new Set(ids);
  store.transact(REORDER_LABEL[how], (d) => {
    for (const parentId of parents) {
      const sib = childrenOf(d, parentId);
      if (!sib) continue;
      const picked = sib.filter((e) => chosen.has(e.id));
      const rest = sib.filter((e) => !chosen.has(e.id));
      if (how === 'front' || how === 'back') {
        sib.splice(0, sib.length, ...(how === 'front' ? [...rest, ...picked] : [...picked, ...rest]));
        continue;
      }
      const order = sib.map((_, i) => i);
      const step = how === 'forward' ? 1 : -1;
      const idxs = order.filter((i) => chosen.has(sib[i]!.id));
      if (how === 'forward') idxs.reverse();
      for (const i of idxs) {
        const j = order.indexOf(i);
        const k = j + step;
        if (k < 0 || k >= order.length || chosen.has(sib[order[k]!]!.id)) continue;
        [order[j], order[k]] = [order[k]!, order[j]!];
      }
      const next = order.map((i) => sib[i]!);
      sib.splice(0, sib.length, ...next);
    }
  });
}

/** Layers-panel drag: put `id` at `index` of `parentId`'s children (null = top level), keeping its label box. */
export function moveLayer(store: EditorStore, id: string, parentId: string | null, index: number): void {
  const doc = store.getState().doc;
  const l = locate(doc, id);
  if (!l) return;
  if (parentId !== null) {
    const p = findElement(doc, parentId);
    let inside = false;
    walk([l.el], (e) => {
      if (e.id === parentId) inside = true;
    });
    if (p?.type !== 'group' || inside) return;
  }
  const same = l.parentId === parentId;
  if (same && index === l.index) return;
  const copy = structuredClone(l.el);
  const box = boxOf(doc, id);
  if (!same && box) reframe(doc, copy, box, frameOrigin(doc, parentId));
  store.transact('Move layer', (d) => {
    const cur = locate(d, id);
    cur?.siblings.splice(cur.index, 1);
    const sib = childrenOf(d, parentId);
    sib?.splice(Math.max(0, Math.min(index, sib.length)), 0, copy);
  }, { select: [id] });
}

const norm = (deg: number): number => ((deg % 360) + 360) % 360;

/** Rotate by a right angle. Boxes turn about their centre (w/h swap for ±90), lines about their midpoint. */
export function rotate(store: EditorStore, ids: readonly string[], by: 90 | -90 | 180): void {
  const doc = store.getState().doc;
  const targets = topmost(doc, elementIds(ids)).filter((id) => !isLocked(doc, id));
  if (targets.length === 0) return;
  store.transact('Rotate', (d) => {
    for (const id of targets) {
      const el = findElement(d, id);
      if (!el) continue;
      if (el.type === 'line') {
        const mx = (el.x1 + el.x2) / 2;
        const my = (el.y1 + el.y2) / 2;
        const turn = (x: number, y: number): [number, number] =>
          by === 180 ? [2 * mx - x, 2 * my - y] : by === 90 ? [mx - (y - my), my + (x - mx)] : [mx + (y - my), my - (x - mx)];
        [el.x1, el.y1] = turn(el.x1, el.y1);
        [el.x2, el.y2] = turn(el.x2, el.y2);
        wholeDots(el);
        continue;
      }
      // Core turns the box about its centre, so the box itself stays put and the content keeps its layout.
      const r = norm((el.rotation ?? 0) + by);
      if (r === 0) delete el.rotation;
      else el.rotation = r;
    }
  });
}

// ── media ────────────────────────────────────────────────────────────────────────────────────────────────

function scaleInsets(p: Insets, s: number): Insets {
  const r = (v: number) => Math.round(v * s);
  if (typeof p === 'number') return r(p);
  if (p.length === 2) return [r(p[0]), r(p[1])];
  return [r(p[0]), r(p[1]), r(p[2]), r(p[3])];
}

function scaleElement(el: Element, s: number, off: { x: number; y: number }, defaultSize: number): void {
  const pos = (v: number, o: number) => Math.round(o + v * s);
  const len = (v: number) => Math.max(1, Math.round(v * s));
  if (el.type === 'line') {
    el.x1 = pos(el.x1, off.x);
    el.x2 = pos(el.x2, off.x);
    el.y1 = pos(el.y1, off.y);
    el.y2 = pos(el.y2, off.y);
    return;
  }
  if (el.x !== undefined || off.x !== 0) el.x = pos(el.x ?? 0, off.x);
  if (el.y !== undefined || off.y !== 0) el.y = pos(el.y ?? 0, off.y);
  if (s === 1) return;
  if (el.w !== undefined) el.w = len(el.w);
  if (el.h !== undefined) el.h = len(el.h);
  if (el.type === 'text') {
    el.size = len(el.size ?? defaultSize);
    if (el.minSize !== undefined) el.minSize = len(el.minSize);
    if (el.maxSize !== undefined) el.maxSize = len(el.maxSize);
  }
  if (el.type === 'barcode' && el.textSize !== undefined) el.textSize = len(el.textSize);
  if (el.type === 'group') for (const c of el.children) scaleElement(c, s, ORIGIN, defaultSize);
}

/**
 * Switch label stock: full media (build it with editor/media/spec.ts `toMedia`) or a built-in size key. Content scales uniformly by
 * min(newW/oldW, newH/oldH) of the label canvases and is centred. One undo step.
 */
export function setMedia(store: EditorStore, to: Template['media'] | string): void {
  const doc = store.getState().doc;
  // A bare key (built-in size) keeps the margin.
  const media: Template['media'] = typeof to === 'string' ? { size: to, ...(doc.media.margin !== undefined ? { margin: doc.media.margin } : {}) } : to;
  if (JSON.stringify(doc.media) === JSON.stringify(media)) return;
  const old = labelSize(doc);
  const nw = labelSize({ media });
  const s = Math.min(nw.w / old.w, nw.h / old.h);
  const off = { x: (nw.w - old.w * s) / 2, y: (nw.h - old.h * s) / 2 };
  const defaultSize = doc.defaults?.size ?? 32;
  const name = resolveMedia(media)?.label ?? `${media.widthMm ?? '?'} × ${media.lengthMm ?? '?'} mm`;
  store.transact(`Label size ${name}`, (d) => {
    d.media = structuredClone(media);
    for (const z of d.zones ?? []) {
      const b = boxOf(doc, zoneSel(z.id));
      if (!b) continue;
      const r = (v: number) => Math.round(v);
      writeZoneBox(z, { x: r(off.x + b.x * s), y: r(off.y + b.y * s), w: r(b.w * s), h: r(b.h * s) }, nw);
      if (z.padding !== undefined && s !== 1) z.padding = scaleInsets(z.padding, s);
    }
    for (const el of d.elements) scaleElement(el, s, el.zone === undefined ? off : ORIGIN, defaultSize);
  });
}

// ── selection (UI only, no history) ──────────────────────────────────────────────────────────────────────

/** Select every top-level element that is visible and unlocked. */
export function selectAll(store: EditorStore): void {
  const ids = store.getState().doc.elements.filter((e) => !e.hidden && !e.locked).map((e) => e.id);
  store.setUi({ selection: ids });
}

export function select(store: EditorStore, ids: readonly string[], mode: 'replace' | 'toggle' | 'add' = 'replace'): void {
  store.setUi((s) => {
    if (mode === 'replace') return { selection: [...ids] };
    const cur = s.selection;
    if (mode === 'add') return { selection: [...cur, ...ids.filter((id) => !cur.includes(id))] };
    const flip = new Set(ids);
    return { selection: [...cur.filter((id) => !flip.has(id)), ...ids.filter((id) => !cur.includes(id))] };
  });
}

// ── fields ───────────────────────────────────────────────────────────────────────────────────────────────

function newField(type: Field['type'], id: string, label: string): Field {
  switch (type) {
    case 'choice':
      return { id, type, label, options: ['Option 1'] };
    case 'date':
      return { id, type, label, default: 'today' };
    case 'counter':
      return { id, type, label, start: 1 };
    default:
      return { id, type, label };
  }
}

/** Append a field; returns its id. */
/** Adds a field; `id`/`label` are used when given (the id must be valid and free), else `fieldN` / "Field N". */
export function addField(store: EditorStore, type: Field['type'], opts: { id?: string; label?: string } = {}): string {
  const doc = store.getState().doc;
  const id = opts.id ?? uniqueId(doc, 'field');
  const f = newField(type, id, opts.label ?? `Field ${(doc.fields?.length ?? 0) + 1}`);
  store.transact('Add field', (d) => {
    (d.fields ??= []).push(f);
  });
  return id;
}

export function updateField(store: EditorStore, id: string, patch: Readonly<Record<string, unknown>>, opts: { coalesce?: string } = {}): void {
  store.transact('Edit field', (d) => {
    const f = d.fields?.find((ff) => ff.id === id);
    if (f) assignProps(f, patch);
  }, { coalesce: opts.coalesce });
}

/**
 * Changes a field's id and rewrites every `{old}` placeholder in the document to match, as one undo step.
 * The caller checks the new id is valid and free.
 */
export function renameField(store: EditorStore, from: string, to: string, patch: Readonly<Record<string, unknown>> = {}): void {
  if (from === to && Object.keys(patch).length === 0) return;
  store.transact('Rename field', (d) => {
    const f = d.fields?.find((ff) => ff.id === from);
    if (!f) return;
    assignProps(f, { ...patch, id: to });
    if (from !== to) walk(d.elements, (el) => renameRefsIn(el, from, to));
  });
}

export function removeField(store: EditorStore, id: string): void {
  store.transact('Remove field', (d) => {
    const i = d.fields?.findIndex((f) => f.id === id) ?? -1;
    if (i >= 0) d.fields?.splice(i, 1);
  });
}

export function moveField(store: EditorStore, id: string, toIndex: number): void {
  store.transact('Move field', (d) => {
    const fields = d.fields;
    const i = fields?.findIndex((f) => f.id === id) ?? -1;
    if (!fields || i < 0) return;
    const [f] = fields.splice(i, 1);
    if (f) fields.splice(Math.max(0, Math.min(toIndex, fields.length)), 0, f);
  });
}

// ── zones ────────────────────────────────────────────────────────────────────────────────────────────────

/** Add a zone (default: centred, half the label) and select it. Returns the zone id (not `zone:`-prefixed). */
export function addZone(store: EditorStore, box?: Box): string {
  const doc = store.getState().doc;
  const { w, h } = labelSize(doc);
  const b = box ?? { x: Math.round(w / 4), y: Math.round(h / 4), w: Math.round(w / 2), h: Math.round(h / 2) };
  const id = uniqueId(doc, 'zone');
  const z: ZoneOverride = { id, name: `Zone ${(doc.zones?.length ?? 0) + 1}`, x: b.x, y: b.y, w: b.w, h: b.h };
  store.transact('Add zone', (d) => {
    (d.zones ??= []).push(z);
  }, { select: [zoneSel(id)] });
  return id;
}

/** Remove a zone (raw id); its elements become absolute boxes where they are now. */
export function removeZone(store: EditorStore, id: string): void {
  const doc = store.getState().doc;
  store.transact('Delete zone', (d) => dropZone(d, doc, id));
}
