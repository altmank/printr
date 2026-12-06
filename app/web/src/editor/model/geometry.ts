/**
 * Read-only geometry over a document: laid-out boxes (memoised per doc object), hit-testing, label/safe boxes.
 * All values are label dots, boxes before the element's own rotation (core `layout` semantics).
 *
 * Rotation: core draws every element turned about its box centre by its own `rotation` (right angles too), then by
 * each ancestor's. So the outline of what prints is the box (or, for text, the ink the renderer reported) turned the
 * same way; `footprintOf` is its axis-aligned bounds.
 */
import {
  DEFAULT_MARGIN_DOTS, layout, MEDIA_SIZES, resolveMedia, shrink, type Box, type LaidOutElement, type LayoutResult, type Template,
} from '@p1l/core';
import { libraryLookups } from '@/library/catalog';
import { isZoneSel, zoneIdOf } from './types';

export type { Box } from '@p1l/core';

export const DPM = 8;

/** How far the drawn content sits inside an element's box (dots, element frame). Negative = spills outside. */
export interface Insets {
  readonly l: number;
  readonly t: number;
  readonly r: number;
  readonly b: number;
}

/** Per element id: where the renderer really drew text inside its box (from core `TextReport.ink`). */
export type InkMap = ReadonlyMap<string, Insets>;

export const insetBox = (b: Box, i: Insets | undefined): Box =>
  i ? { x: b.x + i.l, y: b.y + i.t, w: Math.max(1, b.w - i.l - i.r), h: Math.max(1, b.h - i.t - i.b) } : b;

/** Insets of `inner` inside `outer` (both in the same frame). */
export const insetsOf = (outer: Box, inner: Box): Insets => ({
  l: inner.x - outer.x, t: inner.y - outer.y, r: outer.x + outer.w - (inner.x + inner.w), b: outer.y + outer.h - (inner.y + inner.h),
});
/** A box on whole dots: each edge rounded (the printer has no half dots), at least 1 dot wide and high. */
export const roundBox = (b: Box): Box => {
  const x = Math.round(b.x);
  const y = Math.round(b.y);
  return { x, y, w: Math.max(1, Math.round(b.x + b.w) - x), h: Math.max(1, Math.round(b.y + b.h) - y) };
};

export const mm = (dots: number): number => dots / DPM;
export const dots = (mm: number): number => mm * DPM;

interface Indexed {
  result: LayoutResult;
  /** Laid-out template elements by id (component internals excluded). */
  byId: Map<string, LaidOutElement>;
}

const cache = new WeakMap<Template, Indexed>();
const drawn = new WeakMap<Template, LayoutResult>();

/**
 * Hands geometry the layout the renderer really drew for `doc` (text measured with the loaded fonts, so stacks and
 * auto-sized text sit where they print). Visible elements then take their boxes from it; hidden ones keep the
 * editor's own layout, which the renderer skips.
 */
export function setDrawnLayout(doc: Template, lay: LayoutResult): void {
  drawn.set(doc, lay);
  cache.delete(doc);
}

/**
 * Geometry from the drawn layout, everything else from the editor's own: the drawn one may come from a render of a
 * changed copy (the text being edited is escaped so it draws as typed), and its elements must never leak into the
 * editor as the document's content.
 */
function withDrawn(own: LayoutResult, d: LayoutResult | undefined): LayoutResult {
  if (!d) return own;
  const byId = new Map(d.elements.map((e) => [e.id, e]));
  return {
    ...own,
    zones: d.zones,
    elements: own.elements.map((e) => {
      const de = byId.get(e.id);
      return de ? { ...e, box: de.box, rotation: de.rotation } : e;
    }),
  };
}

function indexed(doc: Template): Indexed {
  let hit = cache.get(doc);
  if (!hit) {
    // Missing values fall back to field defaults inside core resolveFields, so `{location}` shows its default.
    // Library lookups resolve layout presets (zones) and components, as the renderer does.
    const result = withDrawn(layout(doc, {}, { ...libraryLookups, includeHidden: true }), drawn.get(doc));
    const byId = new Map<string, LaidOutElement>();
    for (const e of result.elements) if (e.owner === undefined) byId.set(e.id, e);
    hit = { result, byId };
    cache.set(doc, hit);
  }
  return hit;
}

/** Core layout with every element (hidden ones too, `visible: false`), memoised per doc object. */
export function layoutDoc(doc: Template): LayoutResult {
  return indexed(doc).result;
}

/** The laid-out entry of a template element (not component internals). */
export function laidOut(doc: Template, id: string): LaidOutElement | undefined {
  return indexed(doc).byId.get(id);
}

/** Element id (groups = their box) or `zone:<id>`. Label dots, before rotation. */
export function boxOf(doc: Template, id: string): Box | undefined {
  if (isZoneSel(id)) {
    const zid = zoneIdOf(id);
    const z = layoutDoc(doc).zones.find((zz) => zz.id === zid);
    return z ? { x: z.x, y: z.y, w: z.w, h: z.h } : undefined;
  }
  const e = laidOut(doc, id);
  return e ? { ...e.box } : undefined;
}

export function rotationOf(doc: Template, id: string): number {
  return isZoneSel(id) ? 0 : (laidOut(doc, id)?.rotation ?? 0);
}

export function unionBox(boxes: readonly Box[]): Box | undefined {
  if (boxes.length === 0) return undefined;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const b of boxes) {
    x0 = Math.min(x0, b.x);
    y0 = Math.min(y0, b.y);
    x1 = Math.max(x1, b.x + b.w);
    y1 = Math.max(y1, b.y + b.h);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** What an element visibly occupies, before rotation: its box, or for text the reported ink inside it. */
export function contentBoxOf(doc: Template, id: string, ink?: InkMap): Box | undefined {
  const b = boxOf(doc, id);
  return b && !isZoneSel(id) ? insetBox(b, ink?.get(id)) : b;
}

/** The four corners of the content box after the element's own rotation and its ancestors' (label dots). */
export function cornersOf(doc: Template, id: string, ink?: InkMap): { x: number; y: number }[] | undefined {
  const c = contentBoxOf(doc, id, ink);
  if (!c) return undefined;
  let pts = [{ x: c.x, y: c.y }, { x: c.x + c.w, y: c.y }, { x: c.x + c.w, y: c.y + c.h }, { x: c.x, y: c.y + c.h }];
  if (isZoneSel(id)) return pts;
  const e = laidOut(doc, id);
  if (!e) return pts;
  pts = pts.map((p) => turn(p, e.box, e.rotation));
  const { byId } = indexed(doc);
  for (let i = e.ancestors.length - 1; i >= 0; i--) {
    const a = byId.get(e.ancestors[i] ?? '');
    if (a) pts = pts.map((p) => turn(p, a.box, a.rotation));
  }
  return pts;
}

/** Axis-aligned bounds of what an element visibly covers on the label (rotation applied). */
export function footprintOf(doc: Template, id: string, ink?: InkMap): Box | undefined {
  const pts = cornersOf(doc, id, ink);
  if (!pts) return undefined;
  // Trig leaves 1e-14 crumbs at right angles; footprints are compared and snapped exactly.
  const xs = pts.map((p) => Math.round(p.x * 1e6) / 1e6 + 0);
  const ys = pts.map((p) => Math.round(p.y * 1e6) / 1e6 + 0);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** Union of the selection's footprints. */
export function selectionBounds(doc: Template, ids: readonly string[], ink?: InkMap): Box | undefined {
  return unionBox(ids.map((id) => footprintOf(doc, id, ink)).filter((b): b is Box => b !== undefined));
}

/** Clockwise degrees in [0, 360). */
export const normAngle = (deg: number): number => ((deg % 360) + 360) % 360;

function turn(p: { x: number; y: number }, b: Box, deg: number): { x: number; y: number } {
  const a = normAngle(deg);
  if (a === 0) return p;
  const r = (a * Math.PI) / 180;
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  const dx = p.x - cx;
  const dy = p.y - cy;
  return { x: cx + dx * Math.cos(r) - dy * Math.sin(r), y: cy + dx * Math.sin(r) + dy * Math.cos(r) };
}

function unrotate(p: { x: number; y: number }, b: Box, deg: number): { x: number; y: number } {
  const a = normAngle(deg);
  if (a === 0) return p;
  const r = (-a * Math.PI) / 180;
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  const dx = p.x - cx;
  const dy = p.y - cy;
  return { x: cx + dx * Math.cos(r) - dy * Math.sin(r), y: cy + dx * Math.sin(r) + dy * Math.cos(r) };
}

/** Line stroke width as layout uses it. */
export function lineStroke(doc: Pick<Template, 'defaults'>, el: { stroke?: number | undefined }): number {
  return el.stroke ?? doc.defaults?.stroke ?? 2;
}

/** A line's endpoints in label dots, from its laid-out entry. */
export function lineEnds(doc: Template, e: LaidOutElement): { x1: number; y1: number; x2: number; y2: number } | undefined {
  const el = e.element;
  if (el.type !== 'line') return undefined;
  const s = lineStroke(doc, el);
  const ox = e.box.x + s / 2 - Math.min(el.x1, el.x2);
  const oy = e.box.y + s / 2 - Math.min(el.y1, el.y2);
  return { x1: el.x1 + ox, y1: el.y1 + oy, x2: el.x2 + ox, y2: el.y2 + oy };
}

function distToSegment(px: number, py: number, l: { x1: number; y1: number; x2: number; y2: number }): number {
  const vx = l.x2 - l.x1;
  const vy = l.y2 - l.y1;
  const len2 = vx * vx + vy * vy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - l.x1) * vx + (py - l.y1) * vy) / len2));
  return Math.hypot(px - (l.x1 + t * vx), py - (l.y1 + t * vy));
}

/** Text hit areas hug the ink; a little slack keeps thin text easy to grab. */
const HIT_SLOP = 2;
const grow = (b: Box, d: number): Box => ({ x: b.x - d, y: b.y - d, w: b.w + 2 * d, h: b.h + 2 * d });

const inside = (p: { x: number; y: number }, b: Box): boolean => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;

/**
 * Topmost visible, unlocked element under the label point. Children of a top-level group resolve to that group
 * unless `deep`. Component internals are never targets (the instance box is). Lines: within max(stroke, 4) dots.
 */
export function hitTest(doc: Template, x: number, y: number, opts: { deep?: boolean; ink?: InkMap } = {}): string | null {
  const { result, byId } = indexed(doc);
  for (let i = result.elements.length - 1; i >= 0; i--) {
    const e = result.elements[i];
    if (!e || e.owner !== undefined || !e.visible || e.type === 'group' || e.element.locked) continue;
    if (e.ancestors.some((a) => byId.get(a)?.element.locked)) continue;
    let p = { x, y };
    for (const a of e.ancestors) {
      const ae = byId.get(a);
      if (ae) p = unrotate(p, ae.box, ae.rotation);
    }
    let hit: boolean;
    if (e.element.type === 'line') {
      const ends = lineEnds(doc, e);
      hit = !!ends && distToSegment(p.x, p.y, ends) <= Math.max(lineStroke(doc, e.element), 4);
    } else {
      hit = inside(unrotate(p, e.box, e.rotation), grow(insetBox(e.box, opts.ink?.get(e.id)), HIT_SLOP));
    }
    if (hit) return opts.deep ? e.id : (e.ancestors[0] ?? e.id);
  }
  return null;
}

const intersects = (a: Box, b: Box): boolean => a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;

/** Top-level, visible, unlocked elements whose box intersects `r` (marquee). */
export function idsInRect(doc: Template, r: Box, ink?: InkMap): string[] {
  return layoutDoc(doc)
    .elements.filter((e) => e.owner === undefined && e.ancestors.length === 0 && e.visible && !e.element.locked)
    .filter((e) => {
      const f = footprintOf(doc, e.id, ink);
      return f !== undefined && intersects(f, r);
    })
    .map((e) => e.id);
}

/** Label canvas in dots for any media (built-in key or `custom` mm size); unknown sizes fall back to 30x50 like core. */
export function labelSize(doc: Pick<Template, 'media'>): { w: number; h: number } {
  const m = resolveMedia(doc.media) ?? MEDIA_SIZES['30x50'];
  return { w: m?.width ?? 384, h: m?.height ?? 240 };
}

/** The label minus `media.margin` (core default: 1 mm). */
export function safeBox(doc: Pick<Template, 'media'>): Box {
  const { w, h } = labelSize(doc);
  return shrink({ x: 0, y: 0, w, h }, doc.media.margin ?? DEFAULT_MARGIN_DOTS);
}
