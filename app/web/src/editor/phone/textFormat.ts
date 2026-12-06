import { FONT_WEIGHT_NAMES, type FontWeight } from '@p1l/core';

/** Weight 600+ counts as bold (semibold and up). */
export function isBold(w: FontWeight | undefined): boolean {
  if (w === undefined) return false;
  return (typeof w === 'number' ? w : FONT_WEIGHT_NAMES[w]) >= 600;
}

export const DEFAULT_TEXT_SIZE = 32;
/** Size step for the phone format bar: 0.5 mm. */
export const SIZE_STEP = 4;
export const MIN_TEXT_SIZE = 8;
export const MAX_TEXT_SIZE = 400;

/** Next text size, snapped to the step grid and clamped. */
export function stepSize(size: number | undefined, dir: 1 | -1): number {
  const cur = size ?? DEFAULT_TEXT_SIZE;
  const snapped = dir > 0 ? Math.floor(cur / SIZE_STEP) * SIZE_STEP + SIZE_STEP : Math.ceil(cur / SIZE_STEP) * SIZE_STEP - SIZE_STEP;
  return Math.min(MAX_TEXT_SIZE, Math.max(MIN_TEXT_SIZE, snapped));
}
