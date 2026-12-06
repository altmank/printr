import { cx } from '@/ui';
import s from './ui-StatusDot.module.css';
import type { DotTone } from './ui-printerText';

/** Printer status dot. Decorative: callers put the state in text or an aria-label. */
export function StatusDot({ tone, size = 'md' }: { tone: DotTone; size?: 'md' | 'lg' }) {
  return <span className={cx(s.dot, s[tone], size === 'lg' && s.lg)} aria-hidden />;
}
