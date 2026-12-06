/** Small inspector building blocks bound to the design system. Local to the panels; see the report for promotion. */
import type { ReactNode } from 'react';
import { InspectorRow, NumberField } from '@/ui';
import s from './panels.module.css';
import { toDots, toDotsStep, toMm } from './units';

/** An InspectorRow with a test id (`inspector-<section>-<prop>`). */
/** A labelled inspector row. `fit` lets fixed-size pickers (swatches, line styles) shrink to a 288 px panel. */
export function Row({ testId, label, fit = false, children }: { testId: string; label: string; fit?: boolean; children: ReactNode }) {
  return (
    <div className={fit ? `${s.row} ${s.fit}` : s.row} data-testid={testId}>
      <InspectorRow label={label}>{children}</InspectorRow>
    </div>
  );
}

export interface MmFieldProps {
  /** Value in dots; null = mixed. */
  dots: number | null;
  onDots: (dots: number) => void;
  label: string;
  prefix?: ReactNode;
  /** Drop the "mm" suffix so two fields fit side by side; the row's caption must say the unit. */
  compact?: boolean;
  /** Step in mm (default 0.5). */
  step?: number;
  /** Round the result to this many dots (default 1). */
  snapDots?: number;
  min?: number;
  max?: number;
  disabled?: boolean;
}

/** A NumberField that shows mm and stores whole dots. */
export function MmField({ dots, onDots, label, prefix, step = 0.5, snapDots = 1, min, max, disabled, compact = false }: MmFieldProps) {
  return (
    <NumberField
      aria-label={label}
      value={dots === null ? null : toMm(dots)}
      onChange={(mm) => onDots(snapDots > 1 ? toDotsStep(mm, snapDots) : toDots(mm))}
      prefix={prefix}
      suffix={compact ? undefined : 'mm'}
      step={step}
      precision={2}
      {...(min !== undefined ? { min } : {})}
      {...(max !== undefined ? { max } : {})}
      {...(disabled !== undefined ? { disabled } : {})}
    />
  );
}

export function Caption({ children, tone, testId }: { children: ReactNode; tone?: 'danger'; testId?: string }) {
  return (
    <p className={tone === 'danger' ? `${s.caption} ${s.captionDanger}` : s.caption} role={tone === 'danger' ? 'status' : undefined} data-testid={testId}>
      {children}
    </p>
  );
}
