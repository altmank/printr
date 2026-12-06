import { Minus, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import s from './controls.module.css';

export interface StepperProps {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  'aria-label': string;
}

/** −/value/+ control for copies and counters. Large on touch. */
export function Stepper({ value, onChange, min = 1, max = 999, ...aria }: StepperProps) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const set = (v: number) => onChange(Math.min(max, Math.max(min, v)));
  const label = aria['aria-label'];
  return (
    <div className={s.stepper} role="group" aria-label={label}>
      <button type="button" className={s.stepBtn} aria-label={`Decrease ${label}`} disabled={value <= min} onClick={() => set(value - 1)}>
        <Minus />
      </button>
      <input
        className={s.stepValue}
        inputMode="numeric"
        value={text}
        aria-label={label}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setText(e.target.value.replace(/\D/g, ''))}
        onBlur={() => {
          const n = Number.parseInt(text, 10);
          if (Number.isFinite(n)) set(n);
          else setText(String(value));
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'ArrowUp') set(value + 1);
          if (e.key === 'ArrowDown') set(value - 1);
        }}
      />
      <button type="button" className={s.stepBtn} aria-label={`Increase ${label}`} disabled={value >= max} onClick={() => set(value + 1)}>
        <Plus />
      </button>
    </div>
  );
}
