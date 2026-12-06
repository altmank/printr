/**
 * The label stock a design is made for, as the size picker edits it. Same fields as settings' `CustomRoll`.
 * Written to the template as core media: a built-in `size` key, or explicit `widthMm` + `lengthMm`, plus `gapMm`
 * and `orientation`. The print offset is a device calibration and lives in '@/app/settings'.
 * Dots always come from core `resolveMedia`.
 */
import { DOTS_PER_MM, HEAD_WIDTH_DOTS, MEDIA_SIZES, resolveMedia, type Template } from '@p1l/core';

export type Orientation = 'landscape' | 'portrait';

export interface MediaSpec {
  /** Across the print head, mm. */
  readonly widthMm: number;
  /** Along the feed, mm. */
  readonly lengthMm: number;
  /** Gap between labels on the roll, mm. */
  readonly gapMm: number;
  /** Core semantics: `portrait` (default) runs the design across the head; `landscape` turns it 90° onto the stock. */
  readonly orientation: Orientation;
}

export interface Preset {
  readonly key: string;
  readonly name: string;
  readonly widthMm: number;
  readonly lengthMm: number;
}

/** REEKON stock (core's non-custom MEDIA_SIZES), in core's order. */
export const PRESETS: readonly Preset[] = Object.values(MEDIA_SIZES)
  .filter((m) => !m.custom)
  .map((m) => ({ key: m.key, name: `${m.widthMm} × ${m.lengthMm}`, widthMm: m.widthMm, lengthMm: m.lengthMm }));

export const LIMITS = {
  widthMm: { min: 10, max: 60 },
  lengthMm: { min: 10, max: 200 },
  gapMm: { min: 0, max: 10 },
  offset: { min: -48, max: 48 },
} as const;

/** Printable width of the head, mm. */
export const HEAD_WIDTH_MM = HEAD_WIDTH_DOTS / DOTS_PER_MM;

export const DEFAULT_SPEC: MediaSpec = { widthMm: 50, lengthMm: 30, gapMm: 2, orientation: 'portrait' };

export function presetFor(spec: Pick<MediaSpec, 'widthMm' | 'lengthMm'>): Preset | undefined {
  return PRESETS.find((p) => p.widthMm === spec.widthMm && p.lengthMm === spec.lengthMm);
}

type Media = Template['media'];

/** Template media for a spec, keeping the margin: the preset key, else explicit mm. Defaults are left out. */
export function toMedia(spec: MediaSpec, margin: Media['margin']): Media {
  const preset = presetFor(spec);
  return {
    ...(preset ? { size: preset.key } : { widthMm: spec.widthMm, lengthMm: spec.lengthMm }),
    ...(spec.gapMm !== DEFAULT_SPEC.gapMm ? { gapMm: spec.gapMm } : {}),
    ...(spec.orientation !== DEFAULT_SPEC.orientation ? { orientation: spec.orientation } : {}),
    ...(margin === undefined ? {} : { margin }),
  };
}

/** The spec of an existing template's media. */
export function specFromMedia(media: Media): MediaSpec {
  const m = resolveMedia(media);
  if (!m) return DEFAULT_SPEC;
  return {
    widthMm: m.widthMm,
    lengthMm: m.lengthMm,
    gapMm: media.gapMm ?? DEFAULT_SPEC.gapMm,
    orientation: media.orientation ?? DEFAULT_SPEC.orientation,
  };
}

/** Problems with a spec: `error` blocks saving, `warning` is shown but allowed. */
export interface SpecIssue {
  readonly field: keyof MediaSpec;
  readonly level: 'error' | 'warning';
  readonly message: string;
}

export function checkSpec(spec: MediaSpec): SpecIssue[] {
  const out: SpecIssue[] = [];
  const range = (field: 'widthMm' | 'lengthMm' | 'gapMm') => {
    const v = spec[field];
    const { min, max } = LIMITS[field];
    if (!Number.isFinite(v) || v < min || v > max) out.push({ field, level: 'error', message: `Use ${min}–${max} mm.` });
  };
  range('widthMm');
  range('lengthMm');
  range('gapMm');
  if (spec.widthMm > HEAD_WIDTH_MM && spec.widthMm <= LIMITS.widthMm.max) {
    const lost = (spec.widthMm - HEAD_WIDTH_MM).toFixed(1).replace(/\.0$/, '');
    out.push({ field: 'widthMm', level: 'warning', message: `The head prints ${HEAD_WIDTH_MM} mm; ${lost} mm of the width stays blank.` });
  }
  if (!presetFor(spec)) out.push({ field: 'lengthMm', level: 'warning', message: 'Custom size: not yet tested on paper.' });
  return out;
}
