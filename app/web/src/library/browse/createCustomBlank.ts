import type { Orientation } from '@p1l/core';
import { createBlank } from '@/library/store';

/**
 * Creates a blank label of a custom size (mm: width across the head × length along the feed) and resolves its id.
 * The one place the New label screen creates custom sizes.
 */
export function createCustomBlank(widthMm: number, lengthMm: number, opts: { gapMm?: number; orientation?: Orientation } = {}): Promise<string> {
  return createBlank({ widthMm, lengthMm, ...opts });
}
