/**
 * Place a rendered label canvas onto the 384-dot print head: turn landscape designs onto the stock, then position
 * the label across the head. Labels narrower than the head are centred by default (the roll's real position is a
 * per-printer calibration, `offset`). Output is always 384 dots wide, ready for `encodeJob`.
 */
import { createBitmap1, getDot, setDot, type Bitmap1 } from '../bitmap.ts';
import { HEAD_WIDTH_DOTS, type MediaInfo } from '../schema/media.ts';

export interface HeadOptions {
  /**
   * Calibration in dots: `x` moves the label across the head (+ = towards higher dot numbers), `y` moves it along
   * the feed (+ = later, adds blank rows before; − = crops rows from the top). Default 0, 0 = centred.
   */
  offset?: { x?: number; y?: number };
}

/** Left edge of the label on the head, in dots, before calibration. */
export function headLeft(media: Pick<MediaInfo, 'headDots'>): number {
  return Math.round((HEAD_WIDTH_DOTS - media.headDots) / 2);
}

export function toHeadBitmap(bitmap: Bitmap1, media: Pick<MediaInfo, 'orientation' | 'headDots'>, opts: HeadOptions = {}): Bitmap1 {
  // Landscape: canvas x runs along the feed. Turn 90° clockwise so the design's top lands on the head's high dots.
  const turned = media.orientation === 'landscape';
  const across = turned ? bitmap.height : bitmap.width;
  const along = turned ? bitmap.width : bitmap.height;
  const dx = headLeft(media) + Math.round(opts.offset?.x ?? 0);
  const dy = Math.round(opts.offset?.y ?? 0);
  const out = createBitmap1(HEAD_WIDTH_DOTS, Math.max(1, along + dy));
  for (let r = Math.max(0, -dy); r < along; r++) {
    for (let c = 0; c < across; c++) {
      const x = c + dx;
      if (x < 0 || x >= HEAD_WIDTH_DOTS) continue;
      const on = turned ? getDot(bitmap, r, bitmap.height - 1 - c) : getDot(bitmap, c, r);
      if (on) setDot(out, x, r + dy, true);
    }
  }
  return out;
}
