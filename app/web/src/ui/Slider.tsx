import { Slider as R } from 'radix-ui';
import s from './controls.module.css';

export interface SliderProps {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onChange: (value: number) => void;
  /** Fires once when the drag ends (commit to undo history here). */
  onCommit?: (value: number) => void;
  disabled?: boolean;
  'aria-label': string;
}

export function Slider({ value, min = 0, max = 100, step = 1, onChange, onCommit, disabled, ...aria }: SliderProps) {
  return (
    <R.Root
      className={s.slider}
      value={[value]}
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      onValueChange={(v) => onChange(v[0] ?? value)}
      onValueCommit={(v) => onCommit?.(v[0] ?? value)}
    >
      <R.Track className={s.sliderTrack}>
        <R.Range className={s.sliderRange} />
      </R.Track>
      <R.Thumb className={s.sliderThumb} aria-label={aria['aria-label']} />
    </R.Root>
  );
}
