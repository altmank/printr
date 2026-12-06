/**
 * Stick-risk detection on a label's 1-bit print bitmap.
 *
 * On the P1L with vinyl stock, a wide black band can make the label stick to the head where the band ends: a stutter,
 * a catch line, or a stall (docs/hardware.md, "Stall after a heavy band"). Bars about half the label width print;
 * 94% (inset) sticks; in between is untested, so the line sits just above half. The rule is the band's span, not its
 * distance from the edges. Detection only: the printed output never changes.
 */
import type { Bitmap1 } from '../bitmap.ts';

/** A band needs at least this many consecutive qualifying rows (1 mm at 8 dots/mm). */
export const STICK_BAND_ROWS = 8;
/** A qualifying row has a contiguous span wider than this fraction of the label width... */
export const STICK_SPAN_FRACTION = 0.55;
/** ...that starts and ends black and is at least this fraction black (text knocked out of a bar still counts). */
export const STICK_ROW_FRACTION = 0.8;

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

function dot(bitmap: Bitmap1, row: number, x: number): number {
  return (bitmap.data[row + (x >> 3)]! >> (7 - (x & 7))) & 1;
}

/** Minimum span in dots (strictly wider than STICK_SPAN_FRACTION): 212 on a 384-dot label. */
export function stickSpanDots(width: number): number {
  return Math.floor(STICK_SPAN_FRACTION * width + 1e-9) + 1;
}

/**
 * True if some window [a, b) with b − a ≥ span, black at a and at b − 1, has black(a, b) ≥ 0.8 (b − a). With prefix
 * sums P, that is q(b) ≥ q(a) for q(i) = 5 P(i) − 4 i, so one pass keeping the minimum q(a) over black a ≤ b − span
 * is enough. Black ends mean a 300-dot bar is not padded out to 346 with white.
 */
function bandRow(bitmap: Bitmap1, y: number, span: number): boolean {
  const { width, stride, data } = bitmap;
  const row = y * stride;
  let black = 0;
  for (let i = row, end = row + stride; i < end; i++) black += POPCOUNT[data[i]!]!;
  if (black < STICK_ROW_FRACTION * span) return false;
  const q = new Int32Array(width + 1);
  const ink = new Uint8Array(width);
  for (let x = 0, p = 0; x < width; x++) {
    ink[x] = dot(bitmap, row, x);
    p += ink[x]!;
    q[x + 1] = 5 * p - 4 * (x + 1);
  }
  let min = Infinity;
  for (let b = span; b <= width; b++) {
    if (ink[b - span]) min = Math.min(min, q[b - span]!);
    if (ink[b - 1] && q[b]! >= min) return true;
  }
  return false;
}

/**
 * Bands of at least STICK_BAND_ROWS consecutive rows, each with a contiguous span wider than STICK_SPAN_FRACTION of
 * the label width that starts and ends black and is at least STICK_ROW_FRACTION black. Pass the label's own bitmap (`RenderResult.bitmap`), not
 * a head-width copy with blank margins, so the width is the label's.
 */
export function stickRisk(bitmap: Bitmap1): StickRisk {
  const bands: StickBand[] = [];
  const span = stickSpanDots(bitmap.width);
  let start = -1;
  for (let y = 0; y <= bitmap.height; y++) {
    if (y < bitmap.height && bandRow(bitmap, y, span)) {
      if (start < 0) start = y;
    } else if (start >= 0) {
      if (y - start >= STICK_BAND_ROWS) bands.push({ y0: start, y1: y });
      start = -1;
    }
  }
  return { bands };
}
