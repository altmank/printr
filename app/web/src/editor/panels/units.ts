/** Inspector unit helpers. The document stores dots (8 per mm); the inspector speaks mm (dots in captions). */
import { DOTS_PER_MM } from '@p1l/core';

/** Dots → mm, unrounded. */
export const toMm = (dots: number): number => dots / DOTS_PER_MM;

/** mm → whole dots (the printer has no half dots). */
export const toDots = (mm: number): number => Math.round(mm * DOTS_PER_MM);

/** mm → dots rounded to `step` dots (e.g. 4 dots = 0.5 mm text sizes). Never below `step`. */
export const toDotsStep = (mm: number, step: number): number => Math.max(step, Math.round((mm * DOTS_PER_MM) / step) * step);

/** "12 dots" / "1 dot". */
export const dotsLabel = (dots: number): string => `${Math.round(dots)} ${Math.round(dots) === 1 ? 'dot' : 'dots'}`;

/** Normalise any angle to [0, 360). */
export const normDeg = (deg: number): number => ((deg % 360) + 360) % 360;

/** A single-number inset (padding, margin) or null when it is per-side (shown as mixed). */
export const insetNumber = (v: number | readonly number[] | undefined): number | null => (v === undefined ? 0 : typeof v === 'number' ? v : null);
