/**
 * Snapping for drags and resizes. Targets: label edges and centre, the safe-margin box, zone edges and centres,
 * other visible elements' edges and centres, the equal-gap position between two neighbours, and an optional grid.
 * The nearest target within the threshold wins, per axis. All values are label dots.
 */
import type { Template } from '@p1l/core';
import { footprintOf, labelSize, layoutDoc, mm, safeBox, type Box, type InkMap } from './geometry';
import { isZoneSel, zoneIdOf } from './types';

/**
 * A guide line to draw. `axis: 'x'` = a vertical line at x = `pos` running from y = `from` to `to`; `axis: 'y'` =
 * a horizontal line at y = `pos` from x = `from` to `to`. `label` (distance guides only) = the gap in mm, e.g. "3.5".
 */
export interface Guide {
  axis: 'x' | 'y';
  pos: number;
  from: number;
  to: number;
  label?: string;
}

export interface SnapOptions {
  /** In dots (screen px / zoom). */
  threshold: number;
  /** Grid pitch in dots; 0/undefined = off. */
  grid?: number;
  /** Ids being moved (elements and `zone:<id>`): never targets. */
  exclude: readonly string[];
  /** Text ink insets: text targets are where the text was drawn, not its whole box. */
  ink?: InkMap;
}

export type Handle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

type Axis = 'x' | 'y';

/** A line a box edge can snap to; `from`/`to` = the target's extent on the other axis (for guides). */
interface Target {
  pos: number;
  from: number;
  to: number;
}

interface Targets {
  x: Target[];
  y: Target[];
  /** Other elements' boxes, for gap measuring. */
  neighbours: Box[];
}

const EPS = 0.5;

function collect(doc: Template, exclude: readonly string[], ink?: InkMap): Targets {
  const t: Targets = { x: [], y: [], neighbours: [] };
  const add = (b: Box) => {
    for (const pos of [b.x, b.x + b.w / 2, b.x + b.w]) t.x.push({ pos, from: b.y, to: b.y + b.h });
    for (const pos of [b.y, b.y + b.h / 2, b.y + b.h]) t.y.push({ pos, from: b.x, to: b.x + b.w });
  };
  const { w, h } = labelSize(doc);
  add({ x: 0, y: 0, w, h });
  add(safeBox(doc));
  const ex = new Set(exclude);
  const exZones = new Set(exclude.filter(isZoneSel).map(zoneIdOf));
  const lay = layoutDoc(doc);
  for (const z of lay.zones) if (!exZones.has(z.id)) add({ x: z.x, y: z.y, w: z.w, h: z.h });
  // Groups around a moving child resize with it: not targets either.
  const carriers = new Set(lay.elements.filter((e) => ex.has(e.id)).flatMap((e) => e.ancestors));
  for (const e of lay.elements) {
    if (!e.visible || e.owner !== undefined || ex.has(e.id) || carriers.has(e.id)) continue;
    if (e.ancestors.some((a) => ex.has(a))) continue;
    if (e.ancestors.length === 0 && e.element.zone !== undefined && exZones.has(e.element.zone)) continue;
    if (e.box.w === 0 && e.box.h === 0) continue;
    const f = footprintOf(doc, e.id, ink) ?? e.box;
    add(f);
    t.neighbours.push(f);
  }
  return t;
}

interface Hit {
  d: number;
  /** Grid snaps draw no guide. */
  grid: boolean;
}

function better(best: Hit | undefined, d: number, threshold: number): boolean {
  return Math.abs(d) <= threshold && (!best || Math.abs(d) < Math.abs(best.d));
}

/** Nearest snap for any of `edges` (box coordinates on one axis). `extra` = ready-made offsets (equal gaps). */
function nearest(edges: readonly number[], targets: readonly Target[], opts: SnapOptions, extra: readonly number[] = []): Hit | undefined {
  let best: Hit | undefined;
  for (const e of edges) {
    for (const t of targets) {
      const d = t.pos - e;
      if (better(best, d, opts.threshold)) best = { d, grid: false };
    }
  }
  for (const d of extra) if (better(best, d, opts.threshold)) best = { d, grid: false };
  if (opts.grid && opts.grid > 0) {
    for (const e of edges) {
      const d = Math.round(e / opts.grid) * opts.grid - e;
      if (better(best, d, opts.threshold)) best = { d, grid: true };
    }
  }
  return best;
}

const start = (b: Box, a: Axis) => (a === 'x' ? b.x : b.y);
const size = (b: Box, a: Axis) => (a === 'x' ? b.w : b.h);
const end = (b: Box, a: Axis) => start(b, a) + size(b, a);
const other = (a: Axis): Axis => (a === 'x' ? 'y' : 'x');

/** Alignment guides for every target that lines up with one of `edges` of the (snapped) box. */
function alignGuides(axis: Axis, b: Box, edges: readonly number[], targets: readonly Target[]): Guide[] {
  const o = other(axis);
  const byPos = new Map<number, Guide>();
  for (const e of edges) {
    for (const t of targets) {
      if (Math.abs(t.pos - e) > EPS) continue;
      const g = byPos.get(e) ?? { axis, pos: e, from: start(b, o), to: end(b, o) };
      g.from = Math.min(g.from, t.from);
      g.to = Math.max(g.to, t.to);
      byPos.set(e, g);
    }
  }
  return [...byPos.values()];
}

/** Nearest neighbours before and after `b` on `axis` that overlap it on the other axis. */
function neighboursOf(b: Box, axis: Axis, boxes: readonly Box[]): { before?: Box; after?: Box } {
  const o = other(axis);
  let before: Box | undefined;
  let after: Box | undefined;
  for (const n of boxes) {
    if (end(n, o) <= start(b, o) || start(n, o) >= end(b, o)) continue;
    if (end(n, axis) <= start(b, axis) + EPS && (!before || end(n, axis) > end(before, axis))) before = n;
    if (start(n, axis) >= end(b, axis) - EPS && (!after || start(n, axis) < start(after, axis))) after = n;
  }
  return { ...(before ? { before } : {}), ...(after ? { after } : {}) };
}

/** Offset that centres `b` between its two neighbours (equal gaps), if it has both. */
function equalGap(b: Box, axis: Axis, boxes: readonly Box[]): number[] {
  const { before, after } = neighboursOf(b, axis, boxes);
  if (!before || !after) return [];
  return [(end(before, axis) + start(after, axis) - size(b, axis)) / 2 - start(b, axis)];
}

/** Gap guides (mm labels) from the snapped box to its nearest neighbours on `axis`. */
function gapGuides(b: Box, axis: Axis, boxes: readonly Box[]): Guide[] {
  const o = other(axis);
  const { before, after } = neighboursOf(b, axis, boxes);
  const out: Guide[] = [];
  const measure = (n: Box, from: number, to: number) => {
    if (to - from <= EPS) return;
    const mid = (Math.max(start(b, o), start(n, o)) + Math.min(end(b, o), end(n, o))) / 2;
    out.push({ axis: o, pos: mid, from, to, label: mm(to - from).toFixed(1) });
  };
  if (before) measure(before, end(before, axis), start(b, axis));
  if (after) measure(after, end(b, axis), start(after, axis));
  return out;
}

const edgesOf = (b: Box, a: Axis): number[] => [start(b, a), start(b, a) + size(b, a) / 2, end(b, a)];

/** Snap a moving box (its laid-out box at the pointer position). Returns the offset to add and the guides. */
export function snapMove(doc: Template, box: Box, opts: SnapOptions): { dx: number; dy: number; guides: Guide[] } {
  const t = collect(doc, opts.exclude, opts.ink);
  const hx = nearest(edgesOf(box, 'x'), t.x, opts, equalGap(box, 'x', t.neighbours));
  const hy = nearest(edgesOf(box, 'y'), t.y, opts, equalGap(box, 'y', t.neighbours));
  const dx = hx?.d ?? 0;
  const dy = hy?.d ?? 0;
  const b = { ...box, x: box.x + dx, y: box.y + dy };
  const guides: Guide[] = [];
  if (hx && !hx.grid) guides.push(...alignGuides('x', b, edgesOf(b, 'x'), t.x), ...gapGuides(b, 'x', t.neighbours));
  if (hy && !hy.grid) guides.push(...alignGuides('y', b, edgesOf(b, 'y'), t.y), ...gapGuides(b, 'y', t.neighbours));
  return { dx, dy, guides };
}

/** Snap the edges a resize handle moves. Returns the adjusted box and the guides. */
export function snapResize(doc: Template, box: Box, handle: Handle, opts: SnapOptions): { box: Box; guides: Guide[] } {
  const t = collect(doc, opts.exclude, opts.ink);
  const b = { ...box };
  const guides: Guide[] = [];
  const edgeX = handle.endsWith('e') ? b.x + b.w : handle.endsWith('w') ? b.x : undefined;
  const edgeY = handle.startsWith('s') ? b.y + b.h : handle.startsWith('n') ? b.y : undefined;
  if (edgeX !== undefined) {
    const hit = nearest([edgeX], t.x, opts);
    if (hit) {
      if (handle.endsWith('e')) b.w += hit.d;
      else {
        b.x += hit.d;
        b.w -= hit.d;
      }
      if (!hit.grid) guides.push(...alignGuides('x', b, [edgeX + hit.d], t.x));
    }
  }
  if (edgeY !== undefined) {
    const hit = nearest([edgeY], t.y, opts);
    if (hit) {
      if (handle.startsWith('s')) b.h += hit.d;
      else {
        b.y += hit.d;
        b.h -= hit.d;
      }
      if (!hit.grid) guides.push(...alignGuides('y', b, [edgeY + hit.d], t.y));
    }
  }
  return { box: b, guides };
}

/**
 * Snap a free point (where a drawing tool starts or ends) on each axis: to the nearest target within the threshold
 * (with its guide), else to the grid (`opts.grid`, if set). Always returns whole dots.
 */
export function snapPoint(doc: Template, p: { x: number; y: number }, opts: SnapOptions): { x: number; y: number; guides: Guide[] } {
  const t = collect(doc, opts.exclude, opts.ink);
  const smart = { ...opts, grid: 0 };
  const grid = opts.grid ?? 0;
  const axis = (v: number, targets: readonly Target[]): { v: number; hit: boolean } => {
    const hit = nearest([v], targets, smart);
    if (hit) return { v: Math.round(v + hit.d), hit: true };
    return { v: Math.round(grid > 0 ? Math.round(v / grid) * grid : v), hit: false };
  };
  const x = axis(p.x, t.x);
  const y = axis(p.y, t.y);
  const b = { x: x.v, y: y.v, w: 0, h: 0 };
  const guides = [...(x.hit ? alignGuides('x', b, [x.v], t.x) : []), ...(y.hit ? alignGuides('y', b, [y.v], t.y) : [])];
  return { x: x.v, y: y.v, guides };
}
