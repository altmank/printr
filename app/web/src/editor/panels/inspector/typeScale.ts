/** House type scale for text: one-tap presets next to the mm size field (sizes in dots). */
import type { TextElement } from '@p1l/core';

export type ScaleKey = 'hero' | 'title' | 'body' | 'small' | 'meta';

export interface ScaleStep {
  key: ScaleKey;
  label: string;
  /** Size in dots; none for Hero, which fills its box (fit 'fill'). */
  size?: number;
}

export const TYPE_SCALE: readonly ScaleStep[] = [
  { key: 'hero', label: 'Hero' },
  { key: 'title', label: 'Title', size: 44 },
  { key: 'body', label: 'Body', size: 32 },
  { key: 'small', label: 'Small', size: 24 },
  { key: 'meta', label: 'Meta', size: 18 },
];

type Sized = Pick<TextElement, 'size' | 'fit'>;

/** The step every element matches (Hero = all fill; a sized step = that size and not fill), else null. */
export function scaleOf(els: readonly Sized[], defaultSize: number): ScaleKey | null {
  if (els.length === 0) return null;
  if (els.every((e) => e.fit === 'fill')) return 'hero';
  if (els.some((e) => e.fit === 'fill')) return null;
  const size = els[0]!.size ?? defaultSize;
  if (els.some((e) => (e.size ?? defaultSize) !== size)) return null;
  return TYPE_SCALE.find((st) => st.size === size)?.key ?? null;
}

/** Patch applying `key`: Hero sets fit 'fill'; a sized step sets the size and leaves fill for shrink (fill ignores size). */
export function scalePatch(key: ScaleKey, els: readonly Sized[]): Partial<Sized> {
  const step = TYPE_SCALE.find((st) => st.key === key);
  if (!step?.size) return { fit: 'fill' };
  return els.some((e) => e.fit === 'fill') ? { size: step.size, fit: 'shrink' } : { size: step.size };
}
