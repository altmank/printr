import s from './misc.module.css';

/** Fills a 1-bit label can show. Grays are ordered-dither patterns, as printed. */
export type FillValue = 'none' | 'white' | 'black' | 'gray12' | 'gray25' | 'gray50' | 'gray75';

export const FILL_LABELS: Record<FillValue, string> = {
  none: 'No fill',
  white: 'White',
  black: 'Black',
  gray12: 'Gray 12%',
  gray25: 'Gray 25%',
  gray50: 'Gray 50%',
  gray75: 'Gray 75%',
};

const PATTERNS: Record<Exclude<FillValue, 'none' | 'white' | 'black'>, string> = {
  // 4×4 Bayer-style tiles as data-URI SVGs, scaled 2× so the dots read on screen.
  gray12: tile(['1000', '0000', '0010', '0000']),
  gray25: tile(['1000', '0010', '1000', '0010']),
  gray50: tile(['1010', '0101', '1010', '0101']),
  gray75: tile(['0111', '1101', '0111', '1101']),
};

function tile(rows: string[]): string {
  const rects = rows
    .flatMap((r, y) => [...r].map((c, x) => (c === '1' ? `<rect x="${x}" y="${y}" width="1" height="1"/>` : '')))
    .join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4" fill="%23111">${rects}</svg>`;
  return `url('data:image/svg+xml;utf8,${svg}') 0 0 / 8px 8px`;
}

export function fillBackground(fill: FillValue): string {
  if (fill === 'none') return 'linear-gradient(135deg, transparent 46%, var(--danger) 46%, var(--danger) 54%, transparent 54%), var(--paper)';
  if (fill === 'white') return 'var(--paper)';
  if (fill === 'black') return 'var(--dot)';
  return `${PATTERNS[fill]}, var(--paper)`;
}

export interface SwatchPickerProps {
  value: FillValue | null;
  onChange: (v: FillValue) => void;
  options?: FillValue[];
  'aria-label': string;
}

export function SwatchPicker({ value, onChange, options = ['none', 'white', 'gray12', 'gray25', 'gray50', 'gray75', 'black'], ...aria }: SwatchPickerProps) {
  return (
    <div role="radiogroup" className={s.swatches} aria-label={aria['aria-label']}>
      {options.map((f) => (
        <button
          key={f}
          type="button"
          role="radio"
          aria-checked={value === f}
          aria-label={FILL_LABELS[f]}
          title={FILL_LABELS[f]}
          className={s.swatch}
          style={{ background: fillBackground(f) }}
          onClick={() => onChange(f)}
        />
      ))}
    </div>
  );
}
