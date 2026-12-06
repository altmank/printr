import type { ReactNode } from 'react';
import { cx } from '@/ui';
import s from './CardGrid.module.css';

export interface CardGridProps {
  children: ReactNode;
  /** `grid` wraps; `row` is one horizontally scrolling line (phone recents/favorites). */
  variant?: 'grid' | 'row';
  /** Smaller stages and columns (dense galleries). */
  compact?: boolean;
  className?: string;
  'aria-label'?: string;
}

/**
 * Cards of any label aspect side by side. Every card gets the same stage height and the label is fitted inside it
 * ("contain"): wide labels fill the width, tall and square ones keep their aspect, centred. Equal cells keep the grid's
 * rhythm calm and scannable, which a masonry of mixed heights would not.
 */
export function CardGrid({ children, variant = 'grid', compact, className, ...aria }: CardGridProps) {
  return (
    <div role="list" className={cx(s.grid, variant === 'row' && s.row, compact && s.compact, className)} {...aria}>
      {children}
    </div>
  );
}

/** One grid cell (keeps list semantics). */
export function CardCell({ children }: { children: ReactNode }) {
  return (
    <div role="listitem" className={s.cell}>
      {children}
    </div>
  );
}
