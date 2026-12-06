/**
 * Pure geometry for the image importer: downscale size, quarter-turn rotation, aspect presets, crop box moves and
 * corner resizes, and fitting a crop into the target box. All rects are in pixels of the (downscaled, rotated) source.
 */

export interface Size {
  w: number;
  h: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Quarter turns clockwise: 0, 1 (90°), 2 (180°), 3 (270°). */
export type Turns = 0 | 1 | 2 | 3;

export type AspectPreset = 'fit' | 'free' | 'square' | 'original';

export type Corner = 'nw' | 'ne' | 'sw' | 'se';

/** Longest side of the decoded source. A 12 MP photo drops to about 4 MP, which keeps crop and preview fast. */
export const MAX_SOURCE_SIDE = 2048;

/** Smallest crop side in source pixels. */
export const MIN_CROP = 8;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Size after capping the longest side at `maxSide` (never upscales). Integer, at least 1×1. */
export function downscaleSize(w: number, h: number, maxSide = MAX_SOURCE_SIDE): Size {
  const k = Math.min(1, maxSide / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

export function rotateTurns(t: Turns, dir: 1 | -1): Turns {
  return (((t + dir) % 4) + 4) % 4 as Turns;
}

/** Size of a `w×h` image after `t` quarter turns. */
export function rotatedSize(w: number, h: number, t: Turns): Size {
  return t % 2 === 0 ? { w, h } : { w: h, h: w };
}

/** Maps a crop on a `w×h` image to the same region after the image turns 90° clockwise (1) or counter-clockwise (−1). */
export function rotateRect(r: Rect, w: number, h: number, dir: 1 | -1): Rect {
  return dir === 1 ? { x: h - (r.y + r.h), y: r.x, w: r.h, h: r.w } : { x: r.y, y: w - (r.x + r.w), w: r.h, h: r.w };
}

/** Width / height the preset locks the crop to, or null for free. */
export function presetAspect(preset: AspectPreset, target: Size, image: Size): number | null {
  switch (preset) {
    case 'fit':
      return target.w / target.h;
    case 'square':
      return 1;
    case 'original':
      return image.w / image.h;
    case 'free':
      return null;
  }
}

/** The largest centred crop with this aspect (or the whole image when free). */
export function initialCrop(image: Size, aspect: number | null): Rect {
  if (aspect === null) return { x: 0, y: 0, w: image.w, h: image.h };
  let w = image.w;
  let h = w / aspect;
  if (h > image.h) {
    h = image.h;
    w = h * aspect;
  }
  return { x: (image.w - w) / 2, y: (image.h - h) / 2, w, h };
}

/** Re-shapes a crop to an aspect, keeping its centre and roughly its area, then keeps it inside the image. */
export function applyAspect(r: Rect, aspect: number | null, image: Size): Rect {
  if (aspect === null) return clampRect(r, image);
  const area = r.w * r.h;
  let w = Math.sqrt(area * aspect);
  let h = w / aspect;
  const k = Math.min(1, image.w / w, image.h / h);
  w *= k;
  h *= k;
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  return clampRect({ x: cx - w / 2, y: cy - h / 2, w, h }, image);
}

/** Shrinks a rect to fit the image, then slides it inside. */
export function clampRect(r: Rect, image: Size): Rect {
  const w = clamp(r.w, Math.min(MIN_CROP, image.w), image.w);
  const h = clamp(r.h, Math.min(MIN_CROP, image.h), image.h);
  return { x: clamp(r.x, 0, image.w - w), y: clamp(r.y, 0, image.h - h), w, h };
}

/** Moves a crop by (dx, dy), stopping at the image edges. */
export function moveCrop(r: Rect, dx: number, dy: number, image: Size): Rect {
  return { ...r, x: clamp(r.x + dx, 0, image.w - r.w), y: clamp(r.y + dy, 0, image.h - r.h) };
}

/**
 * Drags one corner to (px, py) while the opposite corner stays put. With an aspect lock the box follows whichever
 * axis the pointer pulls further, and stops at the image edge and at the minimum size without breaking the aspect.
 */
export function resizeCrop(r: Rect, corner: Corner, px: number, py: number, aspect: number | null, image: Size): Rect {
  const left = corner === 'nw' || corner === 'sw';
  const top = corner === 'nw' || corner === 'ne';
  const ax = left ? r.x + r.w : r.x; // anchor (fixed corner)
  const ay = top ? r.y + r.h : r.y;
  const maxW = left ? ax : image.w - ax; // room towards the dragged side
  const maxH = top ? ay : image.h - ay;
  let w = clamp(left ? ax - px : px - ax, 0, maxW);
  let h = clamp(top ? ay - py : py - ay, 0, maxH);
  if (aspect !== null) {
    // follow the axis that asks for the larger box, then fit inside the room
    if (w / aspect > h) h = w / aspect;
    else w = h * aspect;
    const k = Math.min(1, maxW / w, maxH / h);
    w *= k;
    h *= k;
    const minW = Math.max(MIN_CROP, MIN_CROP * aspect);
    if (w < minW && minW <= maxW && minW / aspect <= maxH) {
      w = minW;
      h = minW / aspect;
    }
  } else {
    w = Math.max(w, Math.min(MIN_CROP, maxW));
    h = Math.max(h, Math.min(MIN_CROP, maxH));
  }
  return { x: left ? ax - w : ax, y: top ? ay - h : ay, w, h };
}

/** Rounds a crop to whole source pixels (at least 1×1) for drawing. */
export function roundRect(r: Rect): Rect {
  const x = Math.round(r.x);
  const y = Math.round(r.y);
  return { x, y, w: Math.max(1, Math.round(r.x + r.w) - x), h: Math.max(1, Math.round(r.y + r.h) - y) };
}

/** Largest integer size with the source's aspect that fits inside the box ("contain"). */
export function fitToBox(src: Size, box: Size): Size {
  const k = Math.min(box.w / src.w, box.h / src.h);
  return { w: clamp(Math.round(src.w * k), 1, box.w), h: clamp(Math.round(src.h * k), 1, box.h) };
}

/**
 * Pixel size of the baked PNG: the crop fitted into `scale`× the target box, but never larger than the crop itself
 * (upscaling only adds bytes, the renderer scales anyway).
 */
export function bakeSize(crop: Size, target: Size, scale = 2): Size {
  const fit = fitToBox(crop, { w: target.w * scale, h: target.h * scale });
  if (fit.w <= crop.w && fit.h <= crop.h) return fit;
  return { w: Math.max(1, Math.round(crop.w)), h: Math.max(1, Math.round(crop.h)) };
}

/** Keyboard nudge in source pixels: about half a percent of the long side, ×10 with Shift. */
export function nudgeStep(image: Size, big: boolean): number {
  const base = Math.max(1, Math.round(Math.max(image.w, image.h) / 200));
  return big ? base * 10 : base;
}
