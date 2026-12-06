/** Pure viewport math for the canvas: fit, zoom steps, zoom about a point. Screen units are CSS px. */
import type { View } from '../model/types';

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface Size {
  w: number;
  h: number;
}

export const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 32;
/** Screen px kept free around the label when fitting. */
export const FIT_PADDING = 32;
/** Discrete steps for ⌘+/⌘− and the zoom menu (screen px per dot). */
export const ZOOM_STEPS: readonly number[] = [0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24, 32];

export const clampZoom = (z: number): number => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

/**
 * Pull a zoom onto an integer device-pixel factor when it is close, so dots stay crisp squares.
 * `tolerance` is relative (0.04 = within 4 %).
 */
export function snapZoom(z: number, dpr = 1, tolerance = 0.04): number {
  const device = z * dpr;
  if (device < 1) return clampZoom(z);
  const near = Math.round(device);
  return clampZoom(Math.abs(device - near) <= device * tolerance ? near / dpr : z);
}

/** The next discrete step above (`dir` 1) or below (`dir` -1) the current zoom. */
export function stepZoom(z: number, dir: 1 | -1): number {
  if (dir > 0) return ZOOM_STEPS.find((s) => s > z * 1.001) ?? MAX_ZOOM;
  for (let i = ZOOM_STEPS.length - 1; i >= 0; i--) {
    const s = ZOOM_STEPS[i];
    if (s !== undefined && s < z * 0.999) return s;
  }
  return MIN_ZOOM;
}

/** Pan that centres the label in the free area (viewport minus insets) at a given zoom. */
export function centerView(label: Size, viewport: Size, insets: Insets, zoom: number): View {
  const freeW = viewport.w - insets.left - insets.right;
  const freeH = viewport.h - insets.top - insets.bottom;
  return {
    zoom,
    panX: insets.left + (freeW - label.w * zoom) / 2,
    panY: insets.top + (freeH - label.h * zoom) / 2,
  };
}

/**
 * Largest zoom that shows the whole label in the free area with padding. Above 1 px per dot it rounds down to a whole
 * device-pixel factor when that costs at most 15 % of the size (crisp dots beat a few extra pixels).
 */
export function fitZoom(label: Size, viewport: Size, insets: Insets, dpr = 1, padding = FIT_PADDING): number {
  const freeW = Math.max(1, viewport.w - insets.left - insets.right - padding * 2);
  const freeH = Math.max(1, viewport.h - insets.top - insets.bottom - padding * 2);
  const z = Math.min(freeW / label.w, freeH / label.h);
  const device = z * dpr;
  if (device >= 2) {
    const whole = Math.floor(device);
    if (whole >= device * 0.85) return clampZoom(whole / dpr);
  }
  return clampZoom(z);
}

export function fitView(label: Size, viewport: Size, insets: Insets, dpr = 1): View {
  return centerView(label, viewport, insets, fitZoom(label, viewport, insets, dpr));
}

/** Zoom to `zoom` keeping the label point under screen point (cx, cy) fixed. */
export function zoomAbout(view: View, zoom: number, cx: number, cy: number): View {
  const z = clampZoom(zoom);
  const lx = (cx - view.panX) / view.zoom;
  const ly = (cy - view.panY) / view.zoom;
  return { zoom: z, panX: cx - lx * z, panY: cy - ly * z };
}

/** Zoom factor for a wheel/pinch delta (trackpad pinch arrives as ctrl+wheel with small deltas). */
export function wheelFactor(deltaY: number, deltaMode = 0): number {
  const px = deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 400 : deltaY;
  return Math.exp(-Math.max(-100, Math.min(100, px)) * 0.0035);
}

/** Label dot → screen px and back. */
export const toScreen = (view: View, x: number, y: number): { x: number; y: number } => ({
  x: view.panX + x * view.zoom,
  y: view.panY + y * view.zoom,
});
export const toLabel = (view: View, sx: number, sy: number): { x: number; y: number } => ({
  x: (sx - view.panX) / view.zoom,
  y: (sy - view.panY) / view.zoom,
});

/** Round a screen coordinate to the device pixel grid (keeps the bitmap crisp under fractional pans). */
export const devicePx = (v: number, dpr = 1): number => Math.round(v * dpr) / dpr;

/** Ruler tick spacing in mm: the smallest "nice" step whose labels sit at least `minPx` apart. */
export function rulerStep(pxPerMm: number, minPx = 48): number {
  for (const s of [1, 2, 5, 10, 20, 50, 100]) if (s * pxPerMm >= minPx) return s;
  return 100;
}
