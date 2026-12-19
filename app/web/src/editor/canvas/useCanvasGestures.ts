/**
 * Pointer, wheel and keyboard interaction for the canvas (mouse, pen and touch through Pointer Events):
 * select, move, resize, rotate, line endpoints, marquee, drawing tools, pan and zoom, pinch, long-press, double-click
 * to edit text. Every drag is one undo step (a `coalesce` key, closed with `store.endBurst()` on release).
 * Returns the transient state the overlay draws (guides, marquee, ghost, size pill) and the desk cursor.
 */
import type { Box } from '@p1l/core';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { addZone, insertElement, moveBy, select, setBox, update } from '../model/commands';
import { useEditor } from '../model/context';
import { boxOf, hitTest, idsInRect, laidOut, lineEnds, rotationOf, roundBox, selectionBounds } from '../model/geometry';
import { snapMove, snapPoint, snapResize, type Guide } from '../model/snap';
import type { EditorStore } from '../model/store';
import type { Tool } from '../model/types';
import { isZoneSel, zoneSel } from '../model/types';
import {
  boxFromPoints, nextRotation, pointerAngle, resizeRotated, visualAngle, type Handle,
} from './handles';
import { markUserView, panBy } from './view';
import { currentDpr, screenView } from './transform';
import { snapZoom, toLabel, wheelFactor, zoomAbout } from './viewMath';

/** Screen px a press may travel before it becomes a drag (and the snap distance). */
const DRAG_PX = 4;
const DRAG_PX_TOUCH = 8;
export const SNAP_PX = 6;
const LONG_PRESS_MS = 500;

/**
 * The inline text editor lives inside the canvas. Touches on it place the caret and bring the soft keyboard back; they
 * must not focus the canvas, end the edit or open the element menu. (Its React stopPropagation runs after these
 * native listeners.)
 */
const inField = (t: EventTarget | null): boolean => t instanceof Element && t.closest('textarea, input, [contenteditable="true"]') !== null;
const DOUBLE_TAP_MS = 350;
/** Drags smaller than this many dots count as a click for drawing tools. */
const MIN_DRAW = 3;
/** Drawing tools put their corners and line ends on this grid (0.5 mm) when no smart guide snaps; Alt = any dot. */
const DRAW_GRID = 4;

const DRAW_TOOLS: ReadonlySet<Tool> = new Set<Tool>(['text', 'rect', 'ellipse', 'line', 'qr', 'zone']);
const RESIZE_HANDLES: ReadonlySet<string> = new Set(['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']);

type Pt = { x: number; y: number };

type Gesture =
  | { kind: 'none' }
  | { kind: 'pan'; start: Pt; pan0: Pt }
  | { kind: 'press'; id: string | null; start: Pt; label: Pt; shift: boolean; touch: boolean; wasSole: boolean }
  | { kind: 'move'; ids: readonly string[]; bounds0: Box; label0: Pt; applied: Pt; key: string }
  | { kind: 'resize'; id: string; handle: Handle; box0: Box; angle: number; label0: Pt; key: string }
  | { kind: 'endpoint'; id: string; end: 'p1' | 'p2'; offset: Pt; other: Pt; key: string }
  | { kind: 'rotate'; id: string; center: Pt; a0: number; rot0: number; key: string }
  | { kind: 'marquee'; label0: Pt; base: readonly string[] }
  | { kind: 'draw'; tool: Tool; label0: Pt; start: Pt; dragging: boolean }
  | { kind: 'pinch'; dist0: number; mid0: Pt; zoom0: number; pan0: Pt };

export interface GestureState {
  cursor: 'grab' | 'grabbing' | 'crosshair' | 'move' | undefined;
  guides: readonly Guide[];
  marquee: Box | null;
  ghost: Box | null;
  showSize: boolean;
}

export interface GestureOptions {
  store: EditorStore;
  wellRef: RefObject<HTMLDivElement | null>;
  /** Any pointer handling at all. */
  interactive: boolean;
  /** Selection and editing (false in paper mode: pan and zoom only). */
  editable: boolean;
  onContextMenu?: ((id: string | null, x: number, y: number) => void) | undefined;
}

const NO_GUIDES: readonly Guide[] = [];
const dpr = (): number => window.devicePixelRatio || 1;

const isTyping = (t: EventTarget | null): boolean =>
  t instanceof HTMLElement && (t.isContentEditable || t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT');

/** Constrain b relative to a to 45° steps (Shift while drawing or dragging a line end). */
function constrain45(a: Pt, b: Pt): Pt {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
  return { x: a.x + Math.round(Math.cos(ang) * len), y: a.y + Math.round(Math.sin(ang) * len) };
}

/** Where a drawing drag ends: Shift makes lines snap to 45° and boxes square; QR codes are always square. */
function drawEnd(tool: Tool, a: Pt, b: Pt, shift: boolean): Pt {
  if (!shift && tool !== 'qr') return b;
  if (tool === 'line') return constrain45(a, b);
  const side = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
  return { x: a.x + Math.sign(b.x - a.x || 1) * side, y: a.y + Math.sign(b.y - a.y || 1) * side };
}

export function useCanvasGestures({ store, wellRef, interactive, editable, onContextMenu }: GestureOptions): GestureState {
  const tool = useEditor((st) => st.tool);
  const [guides, setGuides] = useState<readonly Guide[]>(NO_GUIDES);
  const [marquee, setMarquee] = useState<Box | null>(null);
  const [ghost, setGhost] = useState<Box | null>(null);
  const [showSize, setShowSize] = useState(false);
  const [space, setSpace] = useState(false);
  const [busy, setBusy] = useState<'pan' | 'move' | null>(null);
  const ctxMenu = useRef(onContextMenu);
  ctxMenu.current = onContextMenu;

  useEffect(() => {
    const el = wellRef.current;
    if (!el || !interactive) return;
    let g: Gesture = { kind: 'none' };
    let spaceHeld = false;
    let over = false;
    let rawZoom = store.getState().view.zoom;
    let longPress = 0;
    let lastTap = { id: '', at: 0 };
    const pointers = new Map<number, Pt>();

    const local = (e: { clientX: number; clientY: number }): Pt => {
      const r = el.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const toDots = (p: Pt): Pt => toLabel(screenView(store.getState().view, currentDpr()), p.x, p.y);
    const threshold = () => SNAP_PX / store.getState().view.zoom;
    /** A drawing tool's point: smart guides, else the draw grid; whole dots either way (Alt: no snapping). */
    const drawPoint = (label: Pt, alt: boolean): { pt: Pt; guides: readonly Guide[] } => {
      if (alt) return { pt: { x: Math.round(label.x), y: Math.round(label.y) }, guides: NO_GUIDES };
      const st = store.getState();
      const r = snapPoint(st.doc, label, { threshold: threshold(), grid: DRAW_GRID, exclude: [], ink: st.render.ink });
      return { pt: { x: r.x, y: r.y }, guides: r.guides };
    };
    const cancelLongPress = () => {
      window.clearTimeout(longPress);
      longPress = 0;
    };
    const reset = () => {
      cancelLongPress();
      g = { kind: 'none' };
      setGuides(NO_GUIDES);
      setMarquee(null);
      setGhost(null);
      setShowSize(false);
      setBusy(null);
    };
    const finishDrag = () => {
      store.endBurst();
      reset();
    };

    const startPinch = () => {
      const [a, b] = [...pointers.values()];
      if (!a || !b) return;
      if (g.kind === 'move' || g.kind === 'resize' || g.kind === 'rotate' || g.kind === 'endpoint') store.endBurst();
      reset();
      const v = store.getState().view;
      g = { kind: 'pinch', dist0: Math.hypot(a.x - b.x, a.y - b.y), mid0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, zoom0: v.zoom, pan0: { x: v.panX, y: v.panY } };
    };

    const startHandle = (handle: string, p: Pt): boolean => {
      const st = store.getState();
      const id = st.selection.length === 1 ? st.selection[0] : undefined;
      if (!id) return false;
      const label = toDots(p);
      if (handle === 'rotate') {
        const b = boxOf(st.doc, id);
        if (!b) return false;
        const center = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
        g = { kind: 'rotate', id, center, a0: pointerAngle(center.x, center.y, label.x, label.y), rot0: rotationOf(st.doc, id), key: `rotate:${id}` };
        return true;
      }
      if (handle === 'p1' || handle === 'p2') {
        const le = laidOut(st.doc, id);
        const ends = le ? lineEnds(st.doc, le) : undefined;
        if (!le || le.element.type !== 'line' || !ends) return false;
        const offset = { x: ends.x1 - le.element.x1, y: ends.y1 - le.element.y1 };
        const other = handle === 'p1' ? { x: ends.x2, y: ends.y2 } : { x: ends.x1, y: ends.y1 };
        g = { kind: 'endpoint', id, end: handle, offset, other, key: `line:${id}` };
        return true;
      }
      if (!RESIZE_HANDLES.has(handle)) return false;
      const box0 = boxOf(st.doc, id);
      if (!box0) return false;
      g = { kind: 'resize', id, handle: handle as Handle, box0, angle: isZoneSel(id) ? 0 : visualAngle(rotationOf(st.doc, id)), label0: label, key: `resize:${id}` };
      setShowSize(true);
      return true;
    };

    const onDown = (e: PointerEvent) => {
      if (inField(e.target)) return;
      const p = local(e);
      pointers.set(e.pointerId, p);
      if (e.pointerType === 'touch' && pointers.size === 2) {
        startPinch();
        return;
      }
      if (pointers.size > 1 || e.button === 2) return;
      el.focus({ preventScroll: true });
      const v = store.getState().view;
      if (e.button === 1 || spaceHeld || !editable) {
        e.preventDefault();
        g = { kind: 'pan', start: p, pan0: { x: v.panX, y: v.panY } };
        setBusy('pan');
        el.setPointerCapture(e.pointerId);
        return;
      }
      if (e.button !== 0) return;
      const target = e.target instanceof Element ? e.target : null;
      const handle = target?.closest('[data-handle]')?.getAttribute('data-handle');
      if (handle && startHandle(handle, p)) {
        el.setPointerCapture(e.pointerId);
        return;
      }
      const st = store.getState();
      const label = toDots(p);
      if (st.tool !== 'select' && DRAW_TOOLS.has(st.tool)) {
        g = { kind: 'draw', tool: st.tool, label0: drawPoint(label, e.altKey).pt, start: p, dragging: false };
        el.setPointerCapture(e.pointerId);
        return;
      }
      const zoneTag = target?.closest('[data-zone]')?.getAttribute('data-zone');
      const id = zoneTag ? zoneSel(zoneTag) : hitTest(st.doc, label.x, label.y, { deep: e.metaKey || e.ctrlKey });
      const touch = e.pointerType === 'touch';
      const wasSole = id !== null && st.selection.length === 1 && st.selection[0] === id;
      if (id && e.shiftKey) select(store, [id], 'toggle');
      else if (id && !st.selection.includes(id)) select(store, [id]);
      g = { kind: 'press', id, start: p, label, shift: e.shiftKey, touch, wasSole };
      el.setPointerCapture(e.pointerId);
      if (touch) {
        const { clientX, clientY } = e;
        longPress = window.setTimeout(() => {
          if (g.kind !== 'press') return;
          if (g.id && !store.getState().selection.includes(g.id)) select(store, [g.id]);
          ctxMenu.current?.(g.id, clientX, clientY);
          g = { kind: 'none' };
        }, LONG_PRESS_MS);
      }
    };

    const dragMove = (gm: Extract<Gesture, { kind: 'move' }>, label: Pt, alt: boolean) => {
      const st = store.getState();
      let dx = label.x - gm.label0.x;
      let dy = label.y - gm.label0.y;
      if (!alt) {
        const r = snapMove(st.doc, { ...gm.bounds0, x: gm.bounds0.x + dx, y: gm.bounds0.y + dy }, { threshold: threshold(), exclude: gm.ids, ink: st.render.ink });
        dx += r.dx;
        dy += r.dy;
        setGuides(r.guides);
      } else setGuides(NO_GUIDES);
      const tx = Math.round(dx);
      const ty = Math.round(dy);
      if (tx !== gm.applied.x || ty !== gm.applied.y) {
        moveBy(store, gm.ids, tx - gm.applied.x, ty - gm.applied.y, { coalesce: gm.key });
        gm.applied = { x: tx, y: ty };
      }
    };

    const onMove = (e: PointerEvent) => {
      const p = local(e);
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, p);
      const st = store.getState();
      if (g.kind === 'pinch') {
        const [a, b] = [...pointers.values()];
        if (!a || !b) return;
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const base = { zoom: g.zoom0, panX: g.pan0.x + (mid.x - g.mid0.x), panY: g.pan0.y + (mid.y - g.mid0.y) };
        markUserView(store);
        store.setUi({ view: zoomAbout(base, snapZoom(g.zoom0 * (dist / Math.max(1, g.dist0)), dpr()), mid.x, mid.y) });
        return;
      }
      if (g.kind === 'none') {
        if (e.pointerType === 'touch' || !editable || e.buttons !== 0) return;
        const l = toDots(p);
        const hover = hitTest(st.doc, l.x, l.y);
        if (hover !== st.hoverId) store.setUi({ hoverId: hover });
        return;
      }
      const label = toDots(p);
      switch (g.kind) {
        case 'pan':
          markUserView(store);
          store.setUi({ view: { ...st.view, panX: g.pan0.x + p.x - g.start.x, panY: g.pan0.y + p.y - g.start.y } });
          return;
        case 'press': {
          const lim = g.touch ? DRAG_PX_TOUCH : DRAG_PX;
          if (Math.hypot(p.x - g.start.x, p.y - g.start.y) < lim) return;
          cancelLongPress();
          if (g.id) {
            const ids = st.selection.filter((id) => {
              const le = isZoneSel(id) ? undefined : laidOut(st.doc, id);
              return !le?.element.locked;
            });
            const bounds0 = selectionBounds(st.doc, ids);
            if (!bounds0 || ids.length === 0) {
              g = { kind: 'none' };
              return;
            }
            store.setUi({ hoverId: null });
            g = { kind: 'move', ids, bounds0, label0: g.label, applied: { x: 0, y: 0 }, key: `move:${ids.join(',')}` };
            setBusy('move');
            dragMove(g, label, e.altKey);
          } else {
            g = { kind: 'marquee', label0: g.label, base: g.shift ? st.selection : [] };
          }
          return;
        }
        case 'move':
          dragMove(g, label, e.altKey);
          return;
        case 'resize': {
          let box = resizeRotated(g.box0, g.angle, g.handle, label.x - g.label0.x, label.y - g.label0.y, { keepAspect: e.shiftKey });
          if (g.angle === 0 && !e.altKey && !e.shiftKey) {
            const r = snapResize(st.doc, box, g.handle, { threshold: threshold(), exclude: [g.id], ink: st.render.ink });
            box = r.box;
            setGuides(r.guides);
          } else setGuides(NO_GUIDES);
          setBox(store, g.id, box, { coalesce: g.key });
          return;
        }
        case 'endpoint': {
          let q = { x: Math.round(label.x), y: Math.round(label.y) };
          if (e.shiftKey) q = constrain45(g.other, q);
          const ex = q.x - g.offset.x;
          const ey = q.y - g.offset.y;
          update(store, [g.id], g.end === 'p1' ? { x1: ex, y1: ey } : { x2: ex, y2: ey }, { coalesce: g.key, label: 'Move line end' });
          return;
        }
        case 'rotate': {
          const a = pointerAngle(g.center.x, g.center.y, label.x, label.y);
          const r = nextRotation(g.rot0, g.a0, a, e.shiftKey ? 15 : 0);
          update(store, [g.id], { rotation: r === 0 ? undefined : r }, { coalesce: g.key, label: 'Rotate' });
          return;
        }
        case 'marquee': {
          const box = boxFromPoints(g.label0.x, g.label0.y, label.x, label.y);
          setMarquee(box);
          const hits = idsInRect(st.doc, box);
          const base = g.base;
          select(store, base.length ? [...base, ...hits.filter((id) => !base.includes(id))] : hits);
          return;
        }
        case 'draw': {
          if (!g.dragging && Math.hypot(p.x - g.start.x, p.y - g.start.y) < DRAG_PX) return;
          g.dragging = true;
          const q = drawPoint(label, e.altKey);
          const end = drawEnd(g.tool, g.label0, q.pt, e.shiftKey);
          setGhost(boxFromPoints(g.label0.x, g.label0.y, end.x, end.y));
          setGuides(end.x === q.pt.x && end.y === q.pt.y ? q.guides : NO_GUIDES);
          return;
        }
      }
    };

    const finishDraw = (gd: Extract<Gesture, { kind: 'draw' }>, label: Pt, shift: boolean, alt: boolean) => {
      const end = drawEnd(gd.tool, gd.label0, drawPoint(label, alt).pt, shift);
      const box = roundBox(boxFromPoints(gd.label0.x, gd.label0.y, end.x, end.y));
      const dragged = gd.dragging && (box.w >= MIN_DRAW || box.h >= MIN_DRAW);
      const at = dragged ? { x: box.x + box.w / 2, y: box.y + box.h / 2 } : gd.label0;
      store.setUi({ tool: 'select' });
      if (gd.tool === 'zone') {
        addZone(store, dragged ? box : undefined);
        return;
      }
      const kind = gd.tool === 'text' || gd.tool === 'line' || gd.tool === 'ellipse' || gd.tool === 'qr' ? gd.tool : 'rect';
      const id = insertElement(store, kind, at);
      if (dragged && gd.tool === 'line') {
        update(store, [id], { x1: gd.label0.x, y1: gd.label0.y, x2: end.x, y2: end.y }, { label: 'Draw line' });
      } else if (dragged) {
        setBox(store, id, box);
      }
      if (gd.tool === 'text') store.setUi({ editingTextId: id, selection: [id] });
    };

    const onUp = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
      const p = local(e);
      const st = store.getState();
      switch (g.kind) {
        case 'pinch':
          if (pointers.size < 2) reset();
          return;
        case 'press': {
          const { id, shift, touch, wasSole } = g;
          reset();
          if (!id) {
            if (!shift) select(store, []);
            return;
          }
          const le = isZoneSel(id) ? undefined : laidOut(st.doc, id);
          const now = performance.now();
          const doubleTap = touch && lastTap.id === id && now - lastTap.at < DOUBLE_TAP_MS;
          lastTap = { id, at: now };
          if (le?.element.type === 'text' && touch && (wasSole || doubleTap)) {
            store.setUi({ selection: [id], editingTextId: id });
            return;
          }
          if (!shift && st.selection.length > 1) select(store, [id]);
          return;
        }
        case 'draw':
          finishDraw(g, toDots(p), e.shiftKey, e.altKey);
          reset();
          return;
        case 'move':
        case 'resize':
        case 'rotate':
        case 'endpoint':
          finishDrag();
          return;
        default:
          reset();
      }
    };

    const onCancel = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (g.kind !== 'none') finishDrag();
    };

    const onDouble = (e: MouseEvent) => {
      if (!editable) return;
      const st = store.getState();
      const l = toDots(local(e));
      const id = hitTest(st.doc, l.x, l.y, { deep: true });
      const le = id ? laidOut(st.doc, id) : undefined;
      if (id && le?.element.type === 'text') store.setUi({ selection: [id], editingTextId: id });
    };

    const onMenu = (e: MouseEvent) => {
      // Android fires contextmenu on a plain tap in a focused field (its paste bubble): leave the text editor alone.
      if (inField(e.target)) return;
      const fn = ctxMenu.current;
      if (!fn) return;
      e.preventDefault();
      if (!editable) return;
      const st = store.getState();
      const l = toDots(local(e));
      const id = hitTest(st.doc, l.x, l.y);
      if (id && !st.selection.includes(id)) select(store, [id]);
      fn(id, e.clientX, e.clientY);
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const v = store.getState().view;
      if (e.ctrlKey || e.metaKey) {
        if (Math.abs(snapZoom(rawZoom, dpr()) - v.zoom) > 1e-6) rawZoom = v.zoom;
        rawZoom = Math.min(32, Math.max(0.25, rawZoom * wheelFactor(e.deltaY, e.deltaMode)));
        const p = local(e);
        markUserView(store);
        store.setUi({ view: zoomAbout(v, snapZoom(rawZoom, dpr()), p.x, p.y) });
        return;
      }
      const unit = e.deltaMode === 1 ? 16 : 1;
      const dx = e.shiftKey && e.deltaX === 0 ? e.deltaY : e.deltaX;
      const dy = e.shiftKey && e.deltaX === 0 ? 0 : e.deltaY;
      panBy(store, -dx * unit, -dy * unit);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || isTyping(e.target) || !(over || document.activeElement === el)) return;
      e.preventDefault();
      if (!spaceHeld) {
        spaceHeld = true;
        setSpace(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || !spaceHeld) return;
      spaceHeld = false;
      setSpace(false);
    };
    const onEnter = () => {
      over = true;
    };
    const onLeave = () => {
      over = false;
      if (g.kind === 'none' && store.getState().hoverId) store.setUi({ hoverId: null });
    };

    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onCancel);
    el.addEventListener('pointerenter', onEnter);
    el.addEventListener('pointerleave', onLeave);
    el.addEventListener('dblclick', onDouble);
    el.addEventListener('contextmenu', onMenu);
    el.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      cancelLongPress();
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onCancel);
      el.removeEventListener('pointerenter', onEnter);
      el.removeEventListener('pointerleave', onLeave);
      el.removeEventListener('dblclick', onDouble);
      el.removeEventListener('contextmenu', onMenu);
      el.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [store, wellRef, interactive, editable]);

  const cursor: GestureState['cursor'] = busy === 'pan' ? 'grabbing' : space ? 'grab' : busy === 'move' ? 'move'
    : interactive && editable && tool !== 'select' && DRAW_TOOLS.has(tool) ? 'crosshair' : undefined;
  return { cursor, guides, marquee, ghost, showSize };
}
