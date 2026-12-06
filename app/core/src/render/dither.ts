/**
 * Grayscale/RGBA → 1-bit. Luma = 0.299R + 0.587G + 0.114B (as the official app). Transparent pixels are white.
 */
import { createBitmap1, setDot, type Bitmap1 } from '../bitmap.ts';
import type { Dither } from '../schema/elements.ts';

export interface DitherOptions {
  /** Default `threshold`. */
  dither?: Dither;
  /** Luma below this prints black (0–255, default 128). */
  threshold?: number;
  /** −100…100 */
  brightness?: number;
  /** −100…100 */
  contrast?: number;
  invert?: boolean;
}

/** RGBA bytes (canvas ImageData order) → luma 0–255 per pixel, with brightness/contrast/invert applied. */
export function toLuma(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number, o: DitherOptions = {}): Float32Array {
  const n = width * height;
  const out = new Float32Array(n);
  const b = (o.brightness ?? 0) * 2.55;
  const c = (o.contrast ?? 0) / 100;
  const k = c >= 0 ? 1 / Math.max(0.01, 1 - c) : 1 + c;
  for (let i = 0; i < n; i++) {
    const a = rgba[i * 4 + 3]! / 255;
    let y = 0.299 * rgba[i * 4]! + 0.587 * rgba[i * 4 + 1]! + 0.114 * rgba[i * 4 + 2]!;
    y = y * a + 255 * (1 - a);
    y = (y - 128) * k + 128 + b;
    if (o.invert) y = 255 - y;
    out[i] = y < 0 ? 0 : y > 255 ? 255 : y;
  }
  return out;
}

const BAYER8 = [
  0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22,
  3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21,
];

/** Ordered-dither threshold (0–255) at (x, y) from an 8×8 Bayer matrix. Also used for gray fills. */
export function bayerThreshold(x: number, y: number): number {
  return ((BAYER8[(y & 7) * 8 + (x & 7)]! + 0.5) / 64) * 255;
}

/** Luma → Bitmap1 with the chosen dither. */
export function lumaToBitmap1(luma: Float32Array, width: number, height: number, o: DitherOptions = {}): Bitmap1 {
  const bm = createBitmap1(width, height);
  const t = o.threshold ?? 128;
  const mode = o.dither ?? 'threshold';
  if (mode === 'threshold') {
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (luma[y * width + x]! < t) setDot(bm, x, y, true);
    return bm;
  }
  if (mode === 'ordered') {
    const shift = t - 128;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (luma[y * width + x]! < bayerThreshold(x, y) + shift) setDot(bm, x, y, true);
    return bm;
  }
  const buf = Float32Array.from(luma);
  // [dx, dy, weight] kernels
  const kernel: readonly (readonly [number, number, number])[] = mode === 'atkinson'
    ? [[1, 0, 1 / 8], [2, 0, 1 / 8], [-1, 1, 1 / 8], [0, 1, 1 / 8], [1, 1, 1 / 8], [0, 2, 1 / 8]]
    : [[1, 0, 7 / 16], [-1, 1, 3 / 16], [0, 1, 5 / 16], [1, 1, 1 / 16]];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const old = buf[i]!;
      const black = old < t;
      if (black) setDot(bm, x, y, true);
      const err = old - (black ? 0 : 255);
      for (const [dx, dy, w] of kernel) {
        const xx = x + dx;
        const yy = y + dy;
        if (xx >= 0 && xx < width && yy < height) buf[yy * width + xx]! += err * w;
      }
    }
  }
  return bm;
}

/** RGBA → Bitmap1 in one step. */
export function toBitmap1(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number, o: DitherOptions = {}): Bitmap1 {
  return lumaToBitmap1(toLuma(rgba, width, height, o), width, height, o);
}
