import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import s from './controls.module.css';
import { cx } from './cx';
import { Tooltip } from './Tooltip';

export interface SegmentedOption<T extends string> {
  value: T;
  label?: string;
  icon?: ReactNode;
  /** Tooltip/aria label for icon-only options. */
  title?: string;
  disabled?: boolean;
}

export interface SegmentedProps<T extends string> {
  value: T | null;
  options: SegmentedOption<T>[];
  onChange: (value: T) => void;
  'aria-label': string;
  full?: boolean;
  className?: string;
}

/** Single-choice control with a sliding thumb. Arrow keys move the choice. */
export function Segmented<T extends string>({ value, options, onChange, full, className, ...aria }: SegmentedProps<T>) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const [thumb, setThumb] = useState<{ x: number; w: number } | null>(null);
  const index = options.findIndex((o) => o.value === value);

  useLayoutEffect(() => {
    const el = refs.current[index];
    if (!el) {
      setThumb(null);
      return;
    }
    const update = () => setThumb({ x: el.offsetLeft, w: el.offsetWidth });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [index, options.length]);

  const move = (dir: 1 | -1) => {
    const n = options.length;
    for (let step = 1; step <= n; step++) {
      const next = options[(index + dir * step + n * n) % n];
      if (next && !next.disabled) {
        onChange(next.value);
        refs.current[options.indexOf(next)]?.focus();
        return;
      }
    }
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      move(1);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      move(-1);
    }
  };

  return (
    <div role="radiogroup" className={cx(s.seg, full && s.segFull, className)} onKeyDown={onKeyDown} {...aria}>
      {thumb && <span className={s.segThumb} style={{ width: thumb.w, transform: `translateX(${thumb.x}px)` }} aria-hidden />}
      {options.map((o, i) => {
        const on = o.value === value;
        const item = (
          <button
            key={o.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={o.label ? undefined : o.title}
            data-state={on ? 'on' : 'off'}
            tabIndex={on || (index < 0 && i === 0) ? 0 : -1}
            disabled={o.disabled}
            className={s.segItem}
            onClick={() => onChange(o.value)}
          >
            {o.icon}
            {o.label}
          </button>
        );
        return o.title && !o.label ? (
          <Tooltip key={o.value} content={o.title}>
            {item}
          </Tooltip>
        ) : (
          item
        );
      })}
    </div>
  );
}
