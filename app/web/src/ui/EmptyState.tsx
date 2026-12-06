import type { ReactNode } from 'react';
import s from './misc.module.css';

export function EmptyState({ icon, title, children, action }: { icon: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className={s.empty}>
      <div className={s.emptyIcon} aria-hidden>
        {icon}
      </div>
      <h3 className={s.emptyTitle}>{title}</h3>
      {children && <p className={s.emptyText}>{children}</p>}
      {action && <div className={s.emptyAction}>{action}</div>}
    </div>
  );
}
