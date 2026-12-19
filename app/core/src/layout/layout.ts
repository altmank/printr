/**
 * Layout: template + values → absolute boxes for every element (draw order), with zones resolved, stacks flowed,
 * hidden/empty elements collapsed and component instances expanded. The renderer draws from this, and the editor
 * uses it for hit-testing and selection.
 */
import { resolveFields, type ResolveOptions, type ResolvedFields } from '../fields/resolve.ts';
import type { Anchor, Insets } from '../schema/common.ts';
import type { ComponentInstance, Element, GroupElement, Stack, TextElement } from '../schema/elements.ts';
import { DEFAULT_MARGIN_DOTS, MEDIA_SIZES, orientFor, resolveMedia, type MediaInfo, type MediaSpec } from '../schema/media.ts';
import type { Component, Defaults, Layout, Template, Zone, ZoneCoord } from '../schema/template.ts';
import { effectiveZones, type Issue } from '../schema/validate.ts';
import { bindParamRefs } from './params.ts';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Measures text for stacks and auto-sized boxes. The renderer supplies a real one; layout falls back to an estimate. */
export type TextMeasurer = (el: TextElement, text: string, defaults: Defaults | undefined, maxWidth?: number) => { w: number; h: number };

export interface LayoutOptions {
  /** Clock, copy index, copies (see resolveFields). */
  resolve?: ResolveOptions;
  getLayout?: (id: string) => Layout | undefined;
  getComponent?: (id: string) => Component | undefined;
  measureText?: TextMeasurer;
  /**
   * Include hidden/collapsed elements (with `visible: false`) — the editor wants them for the layers panel and the
   * selection. Each sits where it prints when shown: in a stack, where the stack puts it with every sibling shown.
   */
  includeHidden?: boolean;
  /**
   * Lay out at another size than the template's own (e.g. a 30x50 design on 40x60 stock). Without an explicit
   * `orientation` the stock is turned to best match the template's aspect (see `orientFor`).
   */
  media?: MediaSpec | string;
  /** App-configured label sizes by key (custom rolls). */
  mediaSizes?: Readonly<Record<string, MediaInfo>>;
}

export interface LaidOutZone extends Omit<Zone, 'x' | 'y' | 'w' | 'h' | 'right' | 'bottom'>, Box {
  /** Zone rectangle minus padding, in label dots. */
  readonly content: Box;
}

export interface LaidOutElement {
  /** Element id. Component internals are `<instanceId>/<childId>`. */
  readonly id: string;
  readonly type: Element['type'];
  /** The source element (for component internals: the component's element). */
  readonly element: Element;
  /** Path into the template, e.g. `elements[2].children[0]`. Component internals point at their instance. */
  readonly path: string;
  /** Footprint on the label in dots (axis-aligned, before this element's own rotation). */
  readonly box: Box;
  /** Own clockwise rotation in degrees (about the box centre). */
  readonly rotation: number;
  /** Ids of enclosing groups/component instances, outermost first. Their rotations apply on top. */
  readonly ancestors: readonly string[];
  /** Set for elements generated inside a component instance: the instance id. Hit-test the instance instead. */
  readonly owner?: string;
  /** Resolved text (text), data (qr/barcode) or src (image), with placeholders filled. */
  readonly content?: string;
  /**
   * False when hidden, `visibleIf` is false, or collapsed (empty text in a stack), or inside such an element. Only
   * with includeHidden.
   */
  readonly visible: boolean;
  /** Template/component defaults that apply to this element. */
  readonly defaults?: Defaults;
}

export interface LayoutResult {
  readonly media: MediaInfo;
  /** Safe area (label minus `media.margin`, default 1 mm) in dots. */
  readonly safe: Box;
  readonly zones: readonly LaidOutZone[];
  readonly elements: readonly LaidOutElement[];
  readonly fields: ResolvedFields;
  readonly issues: readonly Issue[];
}

export function insets(p: Insets | undefined): { t: number; r: number; b: number; l: number } {
  if (p === undefined) return { t: 0, r: 0, b: 0, l: 0 };
  if (typeof p === 'number') return { t: p, r: p, b: p, l: p };
  if (p.length === 2) return { t: p[0], r: p[1], b: p[0], l: p[1] };
  return { t: p[0], r: p[1], b: p[2], l: p[3] };
}

export function shrink(b: Box, p: Insets | undefined): Box {
  const i = insets(p);
  return { x: b.x + i.l, y: b.y + i.t, w: Math.max(0, b.w - i.l - i.r), h: Math.max(0, b.h - i.t - i.b) };
}

function coord(v: ZoneCoord | undefined, size: number): number | undefined {
  if (v === undefined) return undefined;
  return typeof v === 'number' ? v : (parseFloat(v) / 100) * size;
}

/** One axis from two of start / size / end-inset. */
function axis(start: number | undefined, size: number | undefined, end: number | undefined, total: number): [number, number] | undefined {
  if (start !== undefined && size !== undefined) return [start, size];
  if (start !== undefined && end !== undefined) return [start, Math.max(0, total - start - end)];
  if (size !== undefined && end !== undefined) return [total - end - size, size];
  return undefined;
}

/**
 * A zone's rectangle inside `frame` (the label canvas, or a component's box): absolute dots, percentages of the frame,
 * and `right`/`bottom` insets from its far edges. Undefined when an axis is under-specified.
 */
export function resolveZoneBox(z: Pick<Zone, 'x' | 'y' | 'w' | 'h' | 'right' | 'bottom'>, frame: Box): Box | undefined {
  const h = axis(coord(z.x, frame.w), coord(z.w, frame.w), coord(z.right, frame.w), frame.w);
  const v = axis(coord(z.y, frame.h), coord(z.h, frame.h), coord(z.bottom, frame.h), frame.h);
  if (!h || !v) return undefined;
  return { x: frame.x + h[0], y: frame.y + v[0], w: h[1], h: v[1] };
}

function laidOutZone(z: Zone, b: Box): LaidOutZone {
  const { x: _x, y: _y, w: _w, h: _h, right: _r, bottom: _b, ...rest } = z;
  return { ...rest, ...b, content: shrink(b, z.padding) };
}

/** Place a w×h box inside `area` at `anchor`. */
export function anchorBox(area: Box, w: number, h: number, anchor: Anchor = 'center'): Box {
  const hx = anchor.endsWith('left') ? 0 : anchor.endsWith('right') ? 1 : 0.5;
  const vy = anchor.startsWith('top') ? 0 : anchor.startsWith('bottom') ? 1 : 0.5;
  return { x: area.x + (area.w - w) * hx, y: area.y + (area.h - h) * vy, w, h };
}

/** Rough text size when no real measurer is available (0.55 em per character). */
export const estimateText: TextMeasurer = (el, text, defaults) => {
  const size = el.size ?? defaults?.size ?? 32;
  const lines = text.split('\n');
  const longest = Math.max(0, ...lines.map((l) => l.length));
  return { w: Math.ceil(longest * size * 0.55), h: Math.ceil(lines.length * size * (el.lineHeight ?? 1.15)) };
};

interface Ctx {
  fields: ResolvedFields;
  defaults: Defaults | undefined;
  zones: Map<string, LaidOutZone>;
  opts: LayoutOptions;
  out: LaidOutElement[];
  issues: Issue[];
  idPrefix: string;
  owner: string | undefined;
  /** Template path to report for component internals. */
  ownerPath: string | undefined;
  depth: number;
  /**
   * Placing what is not shown (includeHidden): everything counts as shown, so it lands where it prints when shown,
   * and is emitted with `visible: false`. Its issues are not reported.
   */
  ghost: boolean;
}

const ghostOf = (ctx: Ctx): Ctx => (ctx.ghost ? ctx : { ...ctx, ghost: true, issues: [] });

/** Lay out a template for the given field values. Pure; never throws for content problems (see `issues`). */
export function layout(template: Template, values: Record<string, string | number | boolean | undefined> = {}, opts: LayoutOptions = {}): LayoutResult {
  const issues: Issue[] = [];
  const spec = opts.media ? orientFor(template.media, opts.media, opts.mediaSizes) : template.media;
  let media = resolveMedia(spec, opts.mediaSizes);
  if (!media) {
    issues.push({ path: 'media', message: `unknown media ${JSON.stringify(spec)}`, severity: 'error' });
    media = MEDIA_SIZES['30x50']!;
  }
  const fields = resolveFields(template.fields, values, opts.resolve);
  const eff = effectiveZones(template, opts.getLayout);
  issues.push(...eff.issues);
  const zoneMap = new Map<string, LaidOutZone>();
  eff.zones.forEach((z) => {
    const b = resolveZoneBox(z, { x: 0, y: 0, w: media.width, h: media.height });
    if (b) zoneMap.set(z.id, laidOutZone(z, b));
  });
  const ctx: Ctx = {
    fields, defaults: template.defaults, zones: zoneMap, opts, out: [], issues,
    idPrefix: '', owner: undefined, ownerPath: undefined, depth: 0, ghost: false,
  };
  placeList(template.elements, 'elements', { x: 0, y: 0, w: media.width, h: media.height }, null, [], ctx);
  const safe = shrink({ x: 0, y: 0, w: media.width, h: media.height }, template.media.margin ?? DEFAULT_MARGIN_DOTS);
  return { media, safe, zones: [...zoneMap.values()], elements: ctx.out, fields, issues: ctx.issues };
}

function isVisible(el: Element, ctx: Ctx): boolean {
  return ctx.ghost || (!el.hidden && ctx.fields.isVisible(el.visibleIf));
}

function contentOf(el: Element, fields: ResolvedFields): string | undefined {
  switch (el.type) {
    case 'text': {
      const s = fields.interpolate(el.text);
      return s;
    }
    case 'qr':
    case 'barcode':
      return fields.interpolate(el.data);
    case 'image':
      return fields.interpolate(el.src);
    case 'icon':
      return fields.interpolate(el.icon);
    default:
      return undefined;
  }
}

/** Collapses in a stack: invisible, or text that resolves to empty (unless hideIfEmpty: false). Never in a ghost. */
function collapses(el: Element, ctx: Ctx): boolean {
  if (ctx.ghost) return false;
  if (!isVisible(el, ctx)) return true;
  if (el.type === 'text' && el.hideIfEmpty !== false) return (contentOf(el, ctx.fields) ?? '').trim() === '';
  return false;
}

/**
 * Place a list of sibling elements. `origin` is the coordinate origin for absolute x/y (label or group box).
 * Elements with `zone` go to that zone; zones with a `stack` flow their elements in list order.
 */
function placeList(els: readonly Element[], pathPrefix: string, origin: Box, stack: { stack: Stack; area: Box } | null, ancestors: string[], ctx: Ctx): void {
  if (stack) {
    flow(els.map((el, i) => ({ el, path: `${pathPrefix}[${i}]` })), stack.stack, stack.area, ancestors, ctx);
    return;
  }
  // Zone stacks: gather each stacked zone's elements (in order) and flow them at the first member's draw position.
  const stacked = new Map<string, { el: Element; path: string }[]>();
  els.forEach((el, i) => {
    const z = el.zone !== undefined && ctx.depth === 0 ? ctx.zones.get(el.zone) : undefined;
    if (z?.stack && el.type !== 'line') {
      const list = stacked.get(z.id) ?? [];
      list.push({ el, path: `${pathPrefix}[${i}]` });
      stacked.set(z.id, list);
    }
  });
  const flowed = new Set<string>();
  els.forEach((el, i) => {
    const path = `${pathPrefix}[${i}]`;
    const z = el.zone !== undefined && ctx.depth === 0 ? ctx.zones.get(el.zone) : undefined;
    if (z?.stack && el.type !== 'line') {
      if (!flowed.has(z.id)) {
        flowed.add(z.id);
        flow(stacked.get(z.id)!, z.stack, z.content, ancestors, ctx);
      }
      return;
    }
    if (el.zone !== undefined && ctx.depth === 0 && !z) {
      ctx.issues.push({ path: `${path}.zone`, message: `no zone "${el.zone}"`, severity: 'error' });
    }
    const area = z ? z.content : origin;
    placeOne(el, path, boxFor(el, area, !!z, ctx), ancestors, ctx);
  });
}

/** The box of a non-stacked element: absolute from `area` origin, or inside a zone. */
function boxFor(el: Element, area: Box, inZone: boolean, ctx: Ctx): Box {
  if (el.type === 'line') {
    const s = el.stroke ?? ctx.defaults?.stroke ?? 2;
    const x = Math.min(el.x1, el.x2) - s / 2;
    const y = Math.min(el.y1, el.y2) - s / 2;
    return { x: area.x + x, y: area.y + y, w: Math.abs(el.x2 - el.x1) + s, h: Math.abs(el.y2 - el.y1) + s };
  }
  const natural = naturalSize(el, ctx);
  if (inZone) {
    const w = el.w ?? (el.type === 'component' && natural ? Math.min(natural.w, area.w) : area.w);
    const h = el.h ?? (el.type === 'component' && natural ? Math.min(natural.h, area.h) : area.h);
    const b = anchorBox(area, w, h, el.anchor);
    return { x: b.x + (el.x ?? 0), y: b.y + (el.y ?? 0), w, h };
  }
  return { x: area.x + (el.x ?? 0), y: area.y + (el.y ?? 0), w: el.w ?? natural?.w ?? 0, h: el.h ?? natural?.h ?? 0 };
}

/** Size an element has without an explicit w/h: components' natural size, groups' child bounds, text measure. */
function naturalSize(el: Element, ctx: Ctx, maxWidth?: number): { w: number; h: number } | undefined {
  switch (el.type) {
    case 'component': {
      const c = ctx.opts.getComponent?.(el.ref);
      return c ? { ...c.size } : undefined;
    }
    case 'group': {
      if (el.stack) {
        const visible = el.children.filter((c) => !collapses(c, ctx));
        const sizes = visible.map((c) => ({ w: c.type === 'line' ? 0 : (c.w ?? naturalSize(c, ctx)?.w ?? 0), h: c.type === 'line' ? 0 : (c.h ?? naturalSize(c, ctx)?.h ?? 0) }));
        const gap = (el.stack.gap ?? 0) * Math.max(0, visible.length - 1);
        const p = insets(el.padding);
        const col = el.stack.direction === 'column';
        const main = sizes.reduce((a, s) => a + (col ? s.h : s.w), 0) + gap;
        const cross = Math.max(0, ...sizes.map((s) => (col ? s.w : s.h)));
        return col ? { w: cross + p.l + p.r, h: main + p.t + p.b } : { w: main + p.l + p.r, h: cross + p.t + p.b };
      }
      let w = 0;
      let h = 0;
      for (const c of el.children) {
        const b = boxFor(c, { x: 0, y: 0, w: 0, h: 0 }, false, ctx);
        w = Math.max(w, b.x + b.w);
        h = Math.max(h, b.y + b.h);
      }
      return { w, h };
    }
    case 'text': {
      const text = applyTransform(contentOf(el, ctx.fields) ?? '', el.transform);
      const m = (ctx.opts.measureText ?? estimateText)(el, text, ctx.defaults, maxWidth);
      const p = insets(el.padding);
      return { w: m.w + p.l + p.r, h: m.h + p.t + p.b };
    }
    default:
      return undefined;
  }
}

export function applyTransform(s: string, t: TextElement['transform']): string {
  if (t === 'upper') return s.toUpperCase();
  if (t === 'lower') return s.toLowerCase();
  if (t === 'title') return s.toLowerCase().replace(/(^|[\s\-/(])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase());
  return s;
}

function flow(items: { el: Element; path: string }[], stack: Stack, area: Box, ancestors: string[], ctx: Ctx): void {
  const flowed = items.filter(({ el }) => el.type !== 'line');
  const live = flowed.filter(({ el }) => !collapses(el, ctx));
  if (ctx.opts.includeHidden && live.length < flowed.length) {
    // The collapsed ones go where the stack puts them with every sibling shown (the full design), live ones unmoved.
    const ghost = ghostOf(ctx);
    const boxes = stackBoxes(flowed, stack, area, ghost);
    flowed.forEach((it, i) => {
      if (!live.includes(it)) placeOne(it.el, it.path, boxes[i]!, ancestors, ghost);
    });
  }
  for (const it of items) if (it.el.type === 'line') placeOne(it.el, it.path, boxFor(it.el, area, false, ctx), ancestors, ctx);
  const boxes = stackBoxes(live, stack, area, ctx);
  live.forEach(({ el, path }, i) => placeOne(el, path, boxes[i]!, ancestors, ctx));
}

/** Boxes of stacked (non-line) elements flowed in order through `area`. */
function stackBoxes(live: readonly { el: Element; path: string }[], stack: Stack, area: Box, ctx: Ctx): Box[] {
  const col = stack.direction === 'column';
  const gap = stack.gap ?? 0;
  const mainOf = (b: { w: number; h: number }) => (col ? b.h : b.w);
  const crossAvail = col ? area.w : area.h;
  const sizes = live.map(({ el }) => {
    if (el.type === 'line') return { main: 0, grow: 0 };
    const explicit = col ? el.h : el.w;
    if (explicit !== undefined) return { main: explicit, grow: el.grow ?? 0 };
    if (el.grow !== undefined) return { main: 0, grow: el.grow };
    const nat = naturalSize(el, ctx, col ? (el.w ?? crossAvail) : undefined);
    return nat ? { main: mainOf(nat), grow: 0 } : { main: 0, grow: 1 };
  });
  const totalGap = gap * Math.max(0, live.length - 1);
  const fixed = sizes.reduce((a, s) => a + s.main, 0);
  let leftover = mainOf(area) - fixed - totalGap;
  const growSum = sizes.reduce((a, s) => a + s.grow, 0);
  if (growSum > 0 && leftover > 0) {
    for (const s of sizes) s.main += (leftover * s.grow) / growSum;
    leftover = 0;
  }
  if (leftover < 0) {
    ctx.issues.push({ path: live[0]?.path ?? '', message: `stack overflows its area by ${Math.ceil(-leftover)} dots`, severity: 'warning' });
  }
  const free = Math.max(0, leftover);
  const n = live.length;
  let pos = 0;
  let between = gap;
  switch (stack.justify ?? 'start') {
    case 'center': pos = free / 2; break;
    case 'end': pos = free; break;
    case 'space-between': between = n > 1 ? gap + free / (n - 1) : gap; break;
    case 'space-evenly': pos = free / (n + 1); between = gap + free / (n + 1); break;
    default: break;
  }
  return live.map(({ el }, i) => {
    const main = sizes[i]!.main;
    const explicitCross = el.type === 'line' ? undefined : col ? el.w : el.h;
    const align = stack.align ?? 'stretch';
    const cross = explicitCross ?? (align === 'stretch' ? crossAvail : mainOfCross(el, ctx, col, crossAvail));
    const off = align === 'end' ? crossAvail - cross : align === 'center' || (align === 'stretch' && explicitCross !== undefined) ? (crossAvail - cross) / 2 : 0;
    const x = el.type === 'line' ? 0 : (el.x ?? 0);
    const y = el.type === 'line' ? 0 : (el.y ?? 0);
    const b: Box = col
      ? { x: area.x + off + x, y: area.y + pos + y, w: cross, h: main }
      : { x: area.x + pos + x, y: area.y + off + y, w: main, h: cross };
    pos += main + between;
    return b;
  });
}

function mainOfCross(el: Element, ctx: Ctx, col: boolean, avail: number): number {
  const nat = naturalSize(el, ctx, col ? avail : undefined);
  return nat ? Math.min(avail, col ? nat.w : nat.h) : avail;
}

function placeOne(el: Element, path: string, area: Box, ancestors: string[], ctx: Ctx): void {
  const side = Math.min(area.w, area.h);
  const box = el.type === 'ellipse' && el.fit === 'contain' ? anchorBox(area, side, side, el.anchor) : area;
  const shown = isVisible(el, ctx); // always true in a ghost
  if (!shown && !ctx.opts.includeHidden) return;
  const visible = shown && !ctx.ghost;
  const id = ctx.idPrefix + el.id;
  const content = contentOf(el, ctx.fields);
  ctx.out.push({
    id, type: el.type, element: el, path: ctx.ownerPath ?? path, box, rotation: el.type === 'line' ? 0 : (el.rotation ?? 0),
    ancestors, visible, defaults: ctx.defaults,
    ...(content !== undefined ? { content } : {}),
    ...(ctx.owner ? { owner: ctx.owner } : {}),
  });
  // What a hidden element holds is placed too (not shown), where it prints when the element is shown.
  const inner = shown ? ctx : ghostOf(ctx);
  if (el.type === 'group') placeGroup(el, path, box, [...ancestors, id], inner);
  else if (el.type === 'component') placeComponent(el, path, box, [...ancestors, id], inner);
}

function placeGroup(g: GroupElement, path: string, box: Box, ancestors: string[], ctx: Ctx): void {
  const inner = { ...ctx, depth: ctx.depth + 1 };
  placeList(g.children, `${path}.children`, box, g.stack ? { stack: g.stack, area: shrink(box, g.padding) } : null, ancestors, inner);
}

function placeComponent(inst: ComponentInstance, path: string, box: Box, ancestors: string[], ctx: Ctx): void {
  const c = ctx.opts.getComponent?.(inst.ref);
  if (!c) {
    ctx.issues.push({ path: `${path}.ref`, message: `component "${inst.ref}" not loaded`, severity: ctx.opts.getComponent ? 'error' : 'warning' });
    return;
  }
  const stretch = c.stretch ?? 'none';
  const w = stretch === 'x' || stretch === 'both' ? Math.max(box.w, c.minSize?.w ?? 0) : c.size.w;
  const h = stretch === 'y' || stretch === 'both' ? Math.max(box.h, c.minSize?.h ?? 0) : c.size.h;
  const frame = stretch === 'none' || (w === box.w && h === box.h) ? anchorBox(box, w, h, inst.anchor) : { x: box.x, y: box.y, w, h };
  const sx = frame.w / c.size.w;
  const sy = frame.h / c.size.h;
  const params = resolveFields(c.params, inst.params ?? {}, ctx.opts.resolve, ctx.fields);
  const zones = new Map<string, LaidOutZone>();
  for (const z of c.zones ?? []) {
    const zb = resolveZoneBox(z, frame);
    if (zb) zones.set(z.id, laidOutZone(z, zb));
  }
  const bound = bindParamRefs(c.elements, params.interpolate, (p, message) => {
    ctx.issues.push({ path: `${path}.<component>${p}`, message, severity: 'warning' });
  });
  const scaled = bound.map((el) => scaleElement(el, sx, sy));
  const inner: Ctx = {
    ...ctx, fields: params, defaults: { ...ctx.defaults, ...c.defaults }, zones, depth: 0,
    idPrefix: `${ctx.idPrefix}${inst.id}/`, owner: ctx.owner ?? ctx.idPrefix + inst.id, ownerPath: ctx.ownerPath ?? path,
  };
  placeList(scaled, `${path}.<component>`, frame, null, ancestors, inner);
}

/** Absolute geometry scales with a resized component; zone-placed elements re-lay out instead. */
function scaleElement(el: Element, sx: number, sy: number): Element {
  if (sx === 1 && sy === 1) return el;
  if (el.type === 'line') return el.zone ? el : { ...el, x1: el.x1 * sx, x2: el.x2 * sx, y1: el.y1 * sy, y2: el.y2 * sy };
  if (el.zone) return el;
  return {
    ...el,
    ...(el.x !== undefined ? { x: el.x * sx } : {}),
    ...(el.y !== undefined ? { y: el.y * sy } : {}),
    ...(el.w !== undefined ? { w: el.w * sx } : {}),
    ...(el.h !== undefined ? { h: el.h * sy } : {}),
  } as Element;
}
