/**
 * "May stick" hint: full-width solid black bands can catch vinyl labels at the print head.
 * OFF for now (user, 2026-12-06: "leave off the warning line feature for now"): STICK_HINT_ENABLED gates both the
 * line and the highlights everywhere (Quick print, designer, agent confirm). Detection in core still runs.
 * Quiet and non-blocking: one line under a preview, plus optional row highlights over the 1-bit preview.
 * Never blocks printing and never changes the design. Bands come from core's render result (`stickRisk`).
 */
import { TriangleAlert } from 'lucide-react';
import { cx } from './cx';
import s from './misc.module.css';

/** A run of print rows (dots, y0 inclusive, y1 exclusive) that is solid black edge to edge. */
export interface StickBand {
  readonly y0: number;
  readonly y1: number;
}

/** Feature flag: the user turned the hint off for now. Flip to true to bring back the line and the highlights. */
export const STICK_HINT_ENABLED = false;

export const STICK_HINT_TEXT = 'Edge-to-edge black bands can catch on vinyl labels. Leaving a small margin at the sides avoids it.';

/** Bands from a render result, whatever shape core settles on (`stickRisk: bands[]` or `{ bands }`). */
export function stickBands(result: unknown): readonly StickBand[] {
  const r = (result as { stickRisk?: unknown } | null | undefined)?.stickRisk;
  const bands = Array.isArray(r) ? r : (r as { bands?: unknown } | null | undefined)?.bands;
  return Array.isArray(bands) ? (bands as StickBand[]).filter((b) => b && b.y1 > b.y0) : [];
}

/** One quiet line; renders nothing when there are no bands. */
export function StickHint({ bands, className }: { bands: readonly StickBand[] | undefined; className?: string }) {
  if (!STICK_HINT_ENABLED || !bands?.length) return null;
  return (
    <p className={cx(s.stickHint, className)} role="note" data-testid="stick-hint">
      <TriangleAlert aria-hidden />
      <span>{STICK_HINT_TEXT}</span>
    </p>
  );
}

/**
 * Row highlights for a preview. Place inside a `position: relative` box that exactly covers the label
 * (rows are in the label's own dot rows, top to bottom as previewed; pass the preview's height in dots).
 */
export function StickBands({ bands, heightDots }: { bands: readonly StickBand[] | undefined; heightDots: number }) {
  if (!STICK_HINT_ENABLED || !bands?.length || heightDots <= 0) return null;
  return (
    <div className={s.stickBands} aria-hidden>
      {bands.map((b, i) => (
        <span key={i} style={{ top: `${(b.y0 / heightDots) * 100}%`, height: `${((b.y1 - b.y0) / heightDots) * 100}%` }} />
      ))}
    </div>
  );
}
