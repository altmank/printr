import { NumberField, Slider } from '@/ui';
import s from '../panels.module.css';

export interface SliderFieldProps {
  /** null = mixed (the slider sits at `fallback`). */
  value: number | null;
  fallback: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  step?: number;
  /** Shown value = stored value × scale (e.g. 100 for ratios shown as %). */
  scale?: number;
  suffix?: string;
  label: string;
  disabled?: boolean;
}

/** Slider paired with a compact NumberField (design system: "Slider pairs with a NumberField"). */
export function SliderField({ value, fallback, onChange, min, max, step = 1, scale = 1, suffix, label, disabled }: SliderFieldProps) {
  const precision = Math.max(0, -Math.floor(Math.log10(step * scale) + 1e-9));
  return (
    <>
      <Slider aria-label={label} value={value ?? fallback} min={min} max={max} step={step} onChange={onChange} {...(disabled !== undefined ? { disabled } : {})} />
      <span data-fixed className={s.fixedNarrow}>
        <NumberField
          aria-label={`${label} value`}
          value={value === null ? null : value * scale}
          onChange={(v) => onChange(v / scale)}
          min={min * scale}
          max={max * scale}
          step={step * scale}
          precision={precision}
          {...(suffix ? { suffix } : {})}
          {...(disabled !== undefined ? { disabled } : {})}
        />
      </span>
    </>
  );
}
