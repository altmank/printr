import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import s from './controls.module.css';
import { cx } from './cx';

export interface NumberFieldProps {
  /** null = mixed (multi-selection with different values), or empty when `onEmpty` is set. */
  value: number | null;
  onChange: (value: number) => void;
  /** Optional fields: clearing the text calls this instead of restoring the old value. */
  onEmpty?: () => void;
  /** Shown when empty (e.g. "Optional"). */
  placeholder?: string;
  /** Leading label (e.g. "X", "W", an icon). Drag it horizontally to scrub. */
  prefix?: ReactNode;
  /** Trailing unit, e.g. "mm". */
  suffix?: string;
  min?: number;
  max?: number;
  step?: number;
  /** Decimal places shown. */
  precision?: number;
  disabled?: boolean;
  /**
   * Report every parseable keystroke through onChange (unclamped while typing; clamped and reformatted on blur),
   * and call onEmpty as soon as the text is cleared. For live previews (quick print). Default: commit on blur/Enter.
   */
  live?: boolean;
  'aria-label': string;
  className?: string;
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** Numeric input with unit suffix, ↑/↓ stepping (Shift ×10) and scrub-to-change on the prefix. */
export function NumberField({
  value,
  onChange,
  onEmpty,
  placeholder,
  prefix,
  suffix,
  min = -Infinity,
  max = Infinity,
  step = 1,
  precision = 0,
  disabled,
  live,
  className,
  ...aria
}: NumberFieldProps) {
  const fmt = (v: number | null) => (v === null ? '' : v.toFixed(precision).replace(/\.0+$/, ''));
  const [text, setText] = useState(fmt(value));
  const editing = useRef(false);
  const scrub = useRef<{ x: number; v: number } | null>(null);

  useEffect(() => {
    if (!editing.current) setText(fmt(value));
  }, [value, precision]);

  const commit = (raw: string) => {
    if (onEmpty && raw.trim() === '') {
      onEmpty();
      return;
    }
    const n = Number.parseFloat(raw.replace(',', '.'));
    if (Number.isFinite(n)) {
      const v = clamp(n, min, max);
      onChange(v);
      setText(fmt(v));
    } else setText(fmt(value));
  };

  const onTextChange = (raw: string) => {
    setText(raw);
    if (!live) return;
    if (raw.trim() === '') {
      onEmpty?.();
      return;
    }
    // only complete numbers ("-", "1." and "." are still being typed)
    if (/^\s*-?(\d+([.,]\d+)?|[.,]\d+)\s*$/.test(raw)) onChange(Number.parseFloat(raw.replace(',', '.')));
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      commit(text);
      e.currentTarget.blur();
    } else if (e.key === 'Escape') {
      setText(fmt(value));
      e.currentTarget.blur();
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const d = (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1);
      const next = clamp((value ?? 0) + d, min, max);
      onChange(next);
      setText(fmt(next));
    }
  };

  const onScrubDown = (e: PointerEvent<HTMLSpanElement>) => {
    if (disabled) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    scrub.current = { x: e.clientX, v: value ?? 0 };
  };
  const onScrubMove = (e: PointerEvent<HTMLSpanElement>) => {
    if (!scrub.current) return;
    const dx = e.clientX - scrub.current.x;
    const next = clamp(scrub.current.v + Math.round(dx / 2) * step * (e.shiftKey ? 10 : 1), min, max);
    onChange(Number(next.toFixed(precision)));
  };
  const onScrubUp = () => {
    scrub.current = null;
  };

  return (
    <label className={cx(s.inputWrap, className)} data-disabled={disabled || undefined}>
      {prefix !== undefined && (
        <span
          className={cx(s.affix, s.scrub)}
          onPointerDown={onScrubDown}
          onPointerMove={onScrubMove}
          onPointerUp={onScrubUp}
          onPointerCancel={onScrubUp}
          aria-hidden
        >
          {prefix}
        </span>
      )}
      <input
        inputMode="decimal"
        value={text}
        placeholder={placeholder ?? (value === null && !onEmpty ? 'Mixed' : undefined)}
        disabled={disabled}
        onFocus={(e) => {
          editing.current = true;
          e.currentTarget.select();
        }}
        onBlur={() => {
          editing.current = false;
          commit(text);
        }}
        onChange={(e) => onTextChange(e.target.value)}
        onKeyDown={onKeyDown}
        {...aria}
      />
      {suffix && <span className={s.affix}>{suffix}</span>}
    </label>
  );
}
