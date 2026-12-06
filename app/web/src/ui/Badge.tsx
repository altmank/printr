import type { ReactNode } from 'react';
import { cx } from './cx';
import s from './misc.module.css';

export function Badge({ tone = 'neutral', dot, children }: { tone?: 'neutral' | 'accent' | 'success' | 'warning' | 'danger'; dot?: boolean; children: ReactNode }) {
  return (
    <span className={cx(s.badge, tone !== 'neutral' && s[`badge-${tone}`])}>
      {dot && <span className={s.dot} aria-hidden />}
      {children}
    </span>
  );
}
