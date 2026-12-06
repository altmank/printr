import { ChevronDown } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import s from './misc.module.css';

export interface InspectorSectionProps {
  title: string;
  children: ReactNode;
  /** Small icon buttons on the right of the header (e.g. "+ add field"). */
  actions?: ReactNode;
  defaultOpen?: boolean;
}

export function InspectorSection({ title, children, actions, defaultOpen = true }: InspectorSectionProps) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className={s.section}>
      <div style={{ display: 'flex', alignItems: 'center', paddingRight: 'var(--sp-2)' }}>
        <button type="button" className={s.sectionHead} aria-expanded={open} onClick={() => setOpen(!open)}>
          <ChevronDown aria-hidden />
          {title}
        </button>
        {actions && <div className={s.sectionActions}>{actions}</div>}
      </div>
      {open && <div className={s.sectionBody}>{children}</div>}
    </section>
  );
}

/** Label column + control column. Children are laid out in a row and share the width. */
export function InspectorRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={s.row}>
      <span className={s.rowLabel}>{label}</span>
      <div className={s.rowControl}>{children}</div>
    </div>
  );
}
