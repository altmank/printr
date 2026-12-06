/** Pure selection-handle math: positions, resize (also for freely rotated boxes), rotation, cursors. Units: dots. */
import type { Box } from '@p1l/core';

export type Handle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

/** Handles in drawing order, with their position as a fraction of the box. */
export const HANDLES: readonly { id: Handle; u: number; v: number }[] = [
  { id: 'nw', u: 0, v: 0 },
  { id: 'n', u: 0.5, v: 0 },
  { id: 'ne', u: 1, v: 0 },
  { id: 'e', u: 1, v: 0.5 },
  { id: 'se', u: 1, v: 1 },
  { id: 's', u: 0.5, v: 1 },
  { id: 'sw', u: 0, v: 1 },
  { id: 'w', u: 0, v: 0.5 },
];

/**
 * The handles worth showing for a box of `w` × `h` screen px when each handle's touch area is `hit` px wide. Edge
 * handles go first on a short side (they would overlap the corners), then everything but the bottom-right corner on
 * a box smaller than one touch area, so the body stays draggable.
 */
export function visibleHandles(w: number, h: number, hit: number): readonly Handle[] {
  if (w < hit && h < hit) return ['se'];
  return HANDLES.filter(({ id }) => {
    if ((id === 'n' || id === 's') && w < hit * 2) return false;
    if ((id === 'e' || id === 'w') && h < hit * 2) return false;
    return true;
  }).map((x) => x.id);
}

const UV: Record<Handle, { u: number; v: number }> = Object.fromEntries(HANDLES.map((h) => [h.id, { u: h.u, v: h.v }])) as Record<Handle, { u: number; v: number }>;

export const handleUV = (h: Handle): { u: number; v: number } => UV[h];

/** Core draws every element turned about its box centre (right angles included), so outlines turn the same way. */
export function visualAngle(rotation: number): number {
  return ((rotation % 360) + 360) % 360;
}

const rad = (deg: number) => (deg * Math.PI) / 180;

export function rotatePoint(x: number, y: number, deg: number): { x: number; y: number } {
  const c = Math.cos(rad(deg));
  const s = Math.sin(rad(deg));
  return { x: x * c - y * s, y: x * s + y * c };
}

export interface ResizeOptions {
  /** Keep the aspect ratio (Shift). */
  keepAspect?: boolean;
  /** Smallest width/height in dots. */
  min?: number;
}

/** Resize an unrotated box by dragging `handle` by (dx, dy); the opposite edge or corner stays put. */
export function resizeBox(box: Box, handle: Handle, dx: number, dy: number, opts: ResizeOptions = {}): Box {
  const min = opts.min ?? 1;
  const { u, v } = UV[handle];
  let left = box.x;
  let top = box.y;
  let right = box.x + box.w;
  let bottom = box.y + box.h;
  if (u === 0) left = Math.min(left + dx, right - min);
  if (u === 1) right = Math.max(right + dx, left + min);
  if (v === 0) top = Math.min(top + dy, bottom - min);
  if (v === 1) bottom = Math.max(bottom + dy, top + min);
  let w = right - left;
  let h = bottom - top;
  if (opts.keepAspect && box.w > 0 && box.h > 0) {
    const ratio = box.w / box.h;
    const corner = u !== 0.5 && v !== 0.5;
    if (corner) {
      if (w / box.w > h / box.h) h = w / ratio;
      else w = h * ratio;
    } else if (u === 0.5) w = h * ratio;
    else h = w / ratio;
    w = Math.max(min, w);
    h = Math.max(min, h);
    // Re-anchor: the opposite side stays; edge handles grow symmetrically on the other axis.
    left = u === 0 ? right - w : u === 1 ? left : box.x + (box.w - w) / 2;
    top = v === 0 ? bottom - h : v === 1 ? top : box.y + (box.h - h) / 2;
  }
  return { x: left, y: top, w, h };
}

/**
 * Resize a box drawn rotated by `angle` about its centre. (dx, dy) is the pointer delta in label space. The result is
 * the new unrotated box (same angle) whose opposite handle stays fixed on the label.
 */
export function resizeRotated(box: Box, angle: number, handle: Handle, dx: number, dy: number, opts: ResizeOptions = {}): Box {
  if (angle === 0) return resizeBox(box, handle, dx, dy, opts);
  const local = rotatePoint(dx, dy, -angle);
  const sized = resizeBox(box, handle, local.x, local.y, opts);
  const { u, v } = UV[handle];
  const ou = 1 - u;
  const ov = 1 - v;
  const anchorOf = (b: Box) => rotatePoint((ou - 0.5) * b.w, (ov - 0.5) * b.h, angle);
  const a0 = anchorOf(box);
  const a1 = anchorOf(sized);
  const cx = box.x + box.w / 2 + a0.x - a1.x;
  const cy = box.y + box.h / 2 + a0.y - a1.y;
  return { x: cx - sized.w / 2, y: cy - sized.h / 2, w: sized.w, h: sized.h };
}

/** Pointer angle around a centre, clockwise degrees with 0 = straight up (where the rotation handle sits). */
export function pointerAngle(cx: number, cy: number, x: number, y: number): number {
  return (Math.atan2(x - cx, cy - y) * 180) / Math.PI;
}

/** Rotation after dragging the rotation handle, normalised to [0, 360); `step` snaps (Shift = 15°). */
export function nextRotation(start: number, fromAngle: number, toAngle: number, step = 0): number {
  let r = start + toAngle - fromAngle;
  if (step > 0) r = Math.round(r / step) * step;
  r = ((r % 360) + 360) % 360;
  return Math.round(r * 10) / 10;
}

const CURSORS = ['ns-resize', 'nesw-resize', 'ew-resize', 'nwse-resize'] as const;

/** Resize cursor for a handle on a box rotated by `angle`. */
export function handleCursor(handle: Handle, angle: number): string {
  const { u, v } = UV[handle];
  const base = (Math.atan2(u - 0.5, 0.5 - v) * 180) / Math.PI + angle;
  const idx = ((Math.round(base / 45) % 4) + 4) % 4;
  return CURSORS[idx] ?? 'move';
}

/** Box from two corner points (drawing tools, marquee). */
export function boxFromPoints(ax: number, ay: number, bx: number, by: number): Box {
  return { x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(bx - ax), h: Math.abs(by - ay) };
}
