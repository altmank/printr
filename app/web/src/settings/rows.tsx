import type { ReactNode } from 'react';
import s from './Settings.module.css';

/** A titled card of settings rows. */
export function Group({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <section className={s.group} aria-label={title}>
      <h2 className={s.groupTitle}>
        <span className={s.groupIcon} aria-hidden>
          {icon}
        </span>
        {title}
      </h2>
      <div className={s.card}>{children}</div>
    </section>
  );
}

export function Row({ title, hint, children }: { title: ReactNode; hint?: ReactNode; children?: ReactNode }) {
  return (
    <div className={s.row}>
      <div className={s.rowText}>
        <div className={s.rowTitle}>{title}</div>
        {hint && <div className={s.rowHint}>{hint}</div>}
      </div>
      {children && <div className={s.rowControl}>{children}</div>}
    </div>
  );
}
