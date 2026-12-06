import { MEDIA_SIZES, resolveMedia, type MediaInfo, type MediaSpec } from '@p1l/core';

/** Sizes offered in the size pickers: every built-in stock size. */
export const MEDIA_CHOICES: readonly MediaInfo[] = Object.values(MEDIA_SIZES);

/** What the size pickers show for a doc's media: its label and whether the mapping is verified on real stock. */
export function describeMedia(spec: MediaSpec): { key: string | undefined; label: string; verified: boolean } {
  const m = resolveMedia(spec);
  return { key: spec.size, label: m?.label ?? 'Custom size', verified: m?.verified ?? false };
}
