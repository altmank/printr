/**
 * The one image type every client hands to the printer: a 1-bit bitmap, packed MSB-first, 1 = black.
 * Row `y` occupies bytes [y*stride, (y+1)*stride). The leftmost dot of a row is bit 7 of its first byte.
 * For the P1L head, width = 384 (stride 48); a 30x50 label is 240 rows.
 */
export interface Bitmap1 {
  readonly width: number;
  readonly height: number;
  /** Bytes per row = ceil(width / 8). */
  readonly stride: number;
  readonly data: Uint8Array;
}

export function createBitmap1(width: number, height: number): Bitmap1 {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new RangeError(`bitmap size must be positive integers, got ${width}x${height}`);
  }
  const stride = Math.ceil(width / 8);
  return { width, height, stride, data: new Uint8Array(stride * height) };
}

export function getDot(bm: Bitmap1, x: number, y: number): 0 | 1 {
  if (x < 0 || y < 0 || x >= bm.width || y >= bm.height) return 0;
  return ((bm.data[y * bm.stride + (x >> 3)]! >> (7 - (x & 7))) & 1) as 0 | 1;
}

export function setDot(bm: Bitmap1, x: number, y: number, on: boolean): void {
  if (x < 0 || y < 0 || x >= bm.width || y >= bm.height) return;
  const i = y * bm.stride + (x >> 3);
  const mask = 0x80 >> (x & 7);
  bm.data[i] = on ? bm.data[i]! | mask : bm.data[i]! & ~mask;
}
