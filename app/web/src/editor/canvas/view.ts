/**
 * Viewport actions on the editor store, for the canvas and for the shell (zoom menu, shortcuts).
 * The mounted canvas registers its size here, so `fitView(store)` works from anywhere.
 */
import type { EditorStore } from '../model/store';
import { labelSize } from '../model/geometry';
import {
  NO_INSETS, centerView, clampZoom, fitView as fitMath, snapZoom, stepZoom, zoomAbout,
  type Insets, type Size,
} from './viewMath';

interface Viewport {
  size: Size;
  insets: Insets;
  /** True once the user zoomed or panned: stop re-fitting on resize. */
  userZoomed: boolean;
}

const viewports = new WeakMap<EditorStore, Viewport>();

const dpr = (): number => (typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1);

/** Called by the canvas on mount and resize. */
export function registerViewport(store: EditorStore, size: Size, insets: Insets): Viewport {
  const prev = viewports.get(store);
  const vp: Viewport = { size, insets, userZoomed: prev?.userZoomed ?? false };
  viewports.set(store, vp);
  return vp;
}

export function isUserZoomed(store: EditorStore): boolean {
  return viewports.get(store)?.userZoomed ?? false;
}

/** Mark the view as user-controlled (any manual zoom or pan). */
export function markUserView(store: EditorStore): void {
  const vp = viewports.get(store);
  if (vp) vp.userZoomed = true;
}

/** Fit the whole label in the free area of the canvas, and keep fitting on resize until the user zooms. */
export function fitView(store: EditorStore): void {
  const vp = viewports.get(store);
  if (!vp) return;
  vp.userZoomed = false;
  store.setUi({ view: fitMath(labelSize(store.getState().doc), vp.size, vp.insets, dpr()) });
}

/** Centre the label at a fixed zoom (screen px per dot). */
export function centerAt(store: EditorStore, zoom: number): void {
  const vp = viewports.get(store);
  if (!vp) return;
  store.setUi({ view: centerView(labelSize(store.getState().doc), vp.size, vp.insets, clampZoom(zoom)) });
}

/** Zoom to `zoom` about a canvas point (default: the centre of the free area). `1` = 100 % (1 px per dot). */
export function zoomTo(store: EditorStore, zoom: number, anchor?: { x: number; y: number }): void {
  const vp = viewports.get(store);
  const ins = vp?.insets ?? NO_INSETS;
  const size = vp?.size ?? { w: 0, h: 0 };
  const a = anchor ?? { x: ins.left + (size.w - ins.left - ins.right) / 2, y: ins.top + (size.h - ins.top - ins.bottom) / 2 };
  markUserView(store);
  store.setUi((s) => ({ view: zoomAbout(s.view, snapZoom(zoom, dpr()), a.x, a.y) }));
}

/** One discrete zoom step in (1) or out (-1). */
export function zoomStep(store: EditorStore, dir: 1 | -1): void {
  zoomTo(store, stepZoom(store.getState().view.zoom, dir));
}

/** Pan by a screen delta. */
export function panBy(store: EditorStore, dx: number, dy: number): void {
  markUserView(store);
  store.setUi((s) => ({ view: { ...s.view, panX: s.view.panX + dx, panY: s.view.panY + dy } }));
}

/**
 * Keyboard zoom for the shell to bind: ⌘/Ctrl + `=`/`+` in, `-` out, `0` fit, `1` 100 %.
 * Returns true (and prevents the default) when it handled the event.
 */
export function handleZoomKey(store: EditorStore, e: KeyboardEvent): boolean {
  if (!(e.metaKey || e.ctrlKey) || e.altKey) return false;
  const act: Record<string, () => void> = {
    '=': () => zoomStep(store, 1),
    '+': () => zoomStep(store, 1),
    '-': () => zoomStep(store, -1),
    _: () => zoomStep(store, -1),
    '0': () => fitView(store),
    '1': () => zoomTo(store, 1),
  };
  const fn = act[e.key];
  if (!fn) return false;
  e.preventDefault();
  fn();
  return true;
}
