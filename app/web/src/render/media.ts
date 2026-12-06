/**
 * Label size in dots for any template media: presets (30x50, 50x80, 40x60), app-configured roll keys and explicit
 * custom sizes (`{ widthMm, lengthMm }`). Thin wrapper over core `resolveMedia`, so the app reads sizes in one place.
 */
import { MEDIA_SIZES, resolveMedia, type MediaInfo, type MediaSpec } from '@p1l/core';

export interface LabelDims {
  /** Dots across and along the label as drawn (orientation applied). */
  readonly width: number;
  readonly height: number;
  /** Human size, e.g. "50 × 30 mm". */
  readonly label: string;
  /** Not yet verified on paper. */
  readonly experimental: boolean;
  readonly custom: boolean;
  readonly info: MediaInfo;
}

const FALLBACK = MEDIA_SIZES['30x50'] as MediaInfo;

/** `sizes`: extra keyed sizes (e.g. the user's rolls). Unknown keys fall back to 30x50 so nothing crashes. */
export function labelDims(media: MediaSpec | string, sizes?: Readonly<Record<string, MediaInfo>>): LabelDims {
  const info = resolveMedia(media, sizes) ?? FALLBACK;
  return { width: info.width, height: info.height, label: info.label, experimental: !info.verified, custom: info.custom, info };
}
