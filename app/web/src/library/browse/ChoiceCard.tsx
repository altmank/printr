import type { Template } from '@p1l/core';
import { Loader2 } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import { labelDims, TemplateThumb } from '@/render';
import { cx } from '@/ui';
import s from './ChoiceCard.module.css';

export interface ChoiceCardProps {
  /** The label shown on the stage; omit for an icon tile (Custom…). */
  template?: Template;
  icon?: ReactNode;
  title: string;
  meta?: ReactNode;
  badge?: ReactNode;
  busy?: boolean;
  disabled?: boolean;
  onChoose: () => void;
}

/** A pick-one card for New label: the same stage as library cards, but the whole card is one button. */
export function ChoiceCard({ template, icon, title, meta, badge, busy, disabled, onChoose }: ChoiceCardProps) {
  const dims = template ? labelDims(template.media) : undefined;
  return (
    <button type="button" className={cx(s.card, !template && s.tile)} disabled={disabled || busy} aria-busy={busy} onClick={onChoose}>
      <span className={s.stage}>
        <span className={s.fit}>
          {template && dims ? (
            <span className={s.paper} style={{ '--ar': dims.width / dims.height } as CSSProperties}>
              <TemplateThumb template={template} crisp />
            </span>
          ) : (
            <span className={s.icon}>{icon}</span>
          )}
        </span>
        {busy && (
          <span className={s.busy}>
            <Loader2 aria-hidden />
          </span>
        )}
      </span>
      <span className={s.info}>
        <span className={s.name}>{title}</span>
        {(badge || meta) && (
          <span className={s.metaRow}>
            {badge && <span className={s.badge}>{badge}</span>}
            {meta && <span className={s.meta}>{meta}</span>}
          </span>
        )}
      </span>
    </button>
  );
}
