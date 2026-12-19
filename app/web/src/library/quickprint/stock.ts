/**
 * Which stock a quick print goes on: the template's own size, a size it declares in `media.supports`, or one of the
 * user's rolls (Settings → My rolls). Core turns preset stock to suit the design (`orientFor`); a roll keeps the
 * orientation the user picked for it.
 */
import { orientFor, type MediaSpec, type Template } from '@p1l/core';
import { useMemo, useState } from 'react';
import { useSettings, type CustomRoll } from '@/app/settings';
import { labelDims, type LabelDims } from '@/render';
import type { SelectOption } from '@/ui';

export const NATIVE = 'native';

export interface StockChoice {
  readonly options: readonly SelectOption[];
  readonly value: string;
  readonly setValue: (v: string) => void;
  /** Media to lay out on, or undefined for the template's own. */
  readonly media: MediaSpec | undefined;
  readonly dims: LabelDims;
}

/** Stock options for a template. Pure, for tests. */
export function stockOptions(template: Template, rolls: readonly CustomRoll[]): SelectOption[] {
  const own = labelDims(template.media);
  const out: SelectOption[] = [{ value: NATIVE, label: `${own.label} (designed for)` }];
  const supports = Array.isArray(template.media.supports) ? template.media.supports : [];
  for (const k of supports) {
    const d = labelDims(k);
    if (d.info.key !== own.info.key) out.push({ value: `size:${k}`, label: d.label });
  }
  for (const r of rolls) out.push({ value: `roll:${r.id}`, label: `${r.name} · ${r.widthMm} × ${r.lengthMm} mm` });
  return out;
}

/** The media for an option value; undefined for the template's own size or an option that no longer exists. */
export function stockMedia(template: Template, value: string, rolls: readonly CustomRoll[]): MediaSpec | undefined {
  if (value.startsWith('size:')) return orientFor(template.media, { size: value.slice(5) });
  if (value.startsWith('roll:')) {
    const r = rolls.find((x) => x.id === value.slice(5));
    if (r) return { widthMm: r.widthMm, lengthMm: r.lengthMm, gapMm: r.gapMm, orientation: r.orientation };
  }
  return undefined;
}

export function useStock(template: Template, initial: string = NATIVE): StockChoice {
  const { rolls } = useSettings();
  // Keyed by id: callers may hand a fresh template object on each render.
  const [picked, setPicked] = useState<{ id: string; value: string }>({ id: template.id, value: initial });
  const value = picked.id === template.id ? picked.value : NATIVE;
  const options = useMemo(() => stockOptions(template, rolls), [template, rolls]);
  const media = useMemo(() => stockMedia(template, value, rolls), [template, value, rolls]);
  const dims = useMemo(() => labelDims(media ?? template.media), [media, template.media]);
  return { options, value: media ? value : NATIVE, setValue: (v) => setPicked({ id: template.id, value: v }), media, dims };
}
