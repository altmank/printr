import type { ReactNode } from 'react';
import { cx } from '@/ui';
import s from './Section.module.css';

export interface SectionProps {
  title: string;
  /** Quiet count after the title. */
  count?: number | undefined;
  /** Right side of the header (menu, "See all"). */
  action?: ReactNode;
  /** `sub`: a smaller heading inside a section (a category under Templates). */
  level?: 'main' | 'sub';
  children: ReactNode;
  className?: string;
}

/** A titled block of the library page. */
export function Section({ title, count, action, level = 'main', children, className }: SectionProps) {
  const H = level === 'main' ? 'h2' : 'h3';
  return (
    <section className={cx(s.section, level === 'sub' && s.sub, className)} aria-label={title}>
      <header className={s.head}>
        <H className={s.title}>
          {title}
          {count !== undefined && <span className={s.count}>{count}</span>}
        </H>
        {action && <div className={s.action}>{action}</div>}
      </header>
      {children}
    </section>
  );
}

/** One-line teaching hint where a section has nothing yet. */
export function Hint({ icon, children, action }: { icon: ReactNode; children: ReactNode; action?: ReactNode }) {
  return (
    <div className={s.hint}>
      <span className={s.hintIcon} aria-hidden>
        {icon}
      </span>
      <span className={s.hintText}>{children}</span>
      {action}
    </div>
  );
}
