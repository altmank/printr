/**
 * The one screen transform of the designer canvas. The painted label, the overlay (outlines, handles, guides, zone
 * tags), the rulers, the inline text editor and pointer hit-testing all map label dots ↔ CSS px through here, so they
 * cannot drift apart.
 *
 * screen = origin + dots × zoom, where the origin is the view's pan snapped to the device-pixel grid (so the paper's
 * edge lands on a device pixel). The painted canvas is sized to a whole number of device pixels, the same rounding
 * core uses for a scaled canvas (round(width × scale)).
 */
import { useSyncExternalStore } from 'react';
import type { View } from '../model/types';
import { devicePx, type Size } from './viewMath';

/** `view` with its pan on the device-pixel grid: the transform every canvas layer uses. */
export function screenView(view: View, dpr = 1): View {
  return { zoom: view.zoom, panX: devicePx(view.panX, dpr), panY: devicePx(view.panY, dpr) };
}

export interface PaintSize {
  /** Backing-store size in device pixels at this zoom. */
  readonly devW: number;
  readonly devH: number;
  /** CSS size of the painted canvas (= device size / dpr). */
  readonly cssW: number;
  readonly cssH: number;
  /** Device pixels per label dot. */
  readonly scale: number;
}

export function paintSize(label: Size, zoom: number, dpr = 1): PaintSize {
  const scale = zoom * dpr;
  const devW = Math.max(1, Math.round(label.w * scale));
  const devH = Math.max(1, Math.round(label.h * scale));
  return { devW, devH, cssW: devW / dpr, cssH: devH / dpr, scale };
}

/** A CSS coordinate moved to the nearest device-pixel centre, so 1 px strokes stay sharp at any dpr. */
export function crisp(v: number, dpr = 1): number {
  return (Math.round(v * dpr - 0.5) + 0.5) / dpr;
}

export function currentDpr(): number {
  return typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1;
}

function subscribeDpr(cb: () => void): () => void {
  if (typeof window === 'undefined' || !window.matchMedia) return () => undefined;
  let mq: MediaQueryList | null = null;
  const watch = () => {
    mq?.removeEventListener('change', onChange);
    mq = window.matchMedia(`(resolution: ${currentDpr()}dppx)`);
    mq.addEventListener('change', onChange);
  };
  const onChange = () => {
    watch();
    cb();
  };
  watch();
  return () => mq?.removeEventListener('change', onChange);
}

/** The device-pixel ratio, updated when the window moves to another screen or the browser zoom changes. */
export function useDevicePixelRatio(): number {
  return useSyncExternalStore(subscribeDpr, currentDpr, () => 1);
}
