import type { ReactNode } from 'react';

const style = {
  display: 'inline-flex',
  alignItems: 'center',
  minWidth: 18,
  height: 18,
  padding: '0 5px',
  borderRadius: 'var(--r-xs)',
  background: 'var(--surface-3)',
  borderBottom: '1px solid var(--line-strong)',
  color: 'var(--ink-2)',
  fontSize: 11,
  fontWeight: 500,
  lineHeight: 1,
  fontVariantNumeric: 'tabular-nums',
  fontFamily: 'inherit',
} as const;

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd style={style}>{children}</kbd>;
}
