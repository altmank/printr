import type { ReactNode } from 'react';
import { cx } from '@/ui';
import s from './Gallery.module.css';

/** A titled card on the #/ui sheet. `wide` spans the full row (canvas scenes); `tall` for phone-sized scenes. */
export function ShowcaseCard({ title, note, wide, children, testId }: { title: string; note?: string; wide?: boolean; children: ReactNode; testId?: string }) {
  return (
    <section className={cx(s.card, wide && s.wide)} data-testid={testId}>
      <h2>{title}</h2>
      {note && <p className={s.note}>{note}</p>}
      {children}
    </section>
  );
}

/** A group heading + grid of ShowcaseCards. */
export function ShowcaseGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <h3 className={s.groupTitle}>{title}</h3>
      <div className={s.grid}>{children}</div>
    </>
  );
}
