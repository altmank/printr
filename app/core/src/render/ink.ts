/**
 * Stick-risk detection on a label's 1-bit print bitmap.
 *
 * On the P1L with vinyl stock, a black band that spans the full label width can make the label stick to the head
 * where the band ends: a stutter, a catch line, or a stall (docs/hardware.md, "Stall after a heavy band"). Bars
 * that stop short of either edge have not stuck. Detection only: the printed output never changes.
 */
import type { Bitmap1 } from '../bitmap.ts';

/** A band needs at least this many consecutive qualifying rows (1 mm at 8 dots/mm). */
export const STICK_BAND_ROWS = 8;
/** A qualifying row is at least this fraction black... */
export const STICK_ROW_FRACTION = 0.8;
/** ...and has black within this many dots of both the left and the right edge. */
export const STICK_EDGE_DOTS = 8;

export interface StickBand {
  /** First row of the band. */
  readonly y0: number;
  /** One past the band's last row. */
  readonly y1: number;
}

export interface StickRisk {
  /** Full-width black bands, top to bottom. Empty when the label has none. */
  readonly bands: readonly StickBand[];
}

const POPCOUNT = Uint8Array.from({ length: 256 }, (_, b) => {
  let n = 0;
  for (let v = b; v; v &= v - 1) n++;
  return n;
});

function dot(bitmap: Bitmap1, row: number, x: number): boolean {
  return ((bitmap.data[row + (x >> 3)]! >> (7 - (x & 7))) & 1) === 1;
}

function fullWidthRow(bitmap: Bitmap1, y: number): boolean {
  const { width, stride, data } = bitmap;
  const row = y * stride;
  let black = 0;
  for (let i = row, end = row + stride; i < end; i++) black += POPCOUNT[data[i]!]!;
  if (black < STICK_ROW_FRACTION * width) return false;
  const edge = Math.min(STICK_EDGE_DOTS, width - 1);
  let left = false;
  let right = false;
  for (let x = 0; x <= edge && !left; x++) left = dot(bitmap, row, x);
  for (let x = width - 1; x >= width - 1 - edge && !right; x--) right = dot(bitmap, row, x);
  return left && right;
}

/**
 * Bands of at least STICK_BAND_ROWS consecutive rows that are at least STICK_ROW_FRACTION black and reach within
 * STICK_EDGE_DOTS of both edges. Pass the label's own bitmap (`RenderResult.bitmap`), not a head-width copy with
 * blank margins, so "edge" means the label's edge.
 */
export function stickRisk(bitmap: Bitmap1): StickRisk {
  const bands: StickBand[] = [];
  let start = -1;
  for (let y = 0; y <= bitmap.height; y++) {
    if (y < bitmap.height && fullWidthRow(bitmap, y)) {
      if (start < 0) start = y;
    } else if (start >= 0) {
      if (y - start >= STICK_BAND_ROWS) bands.push({ y0: start, y1: y });
      start = -1;
    }
  }
  return { bands };
}
