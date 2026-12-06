import { X } from 'lucide-react';
import { Dialog as R } from 'radix-ui';
import type { CSSProperties, ReactNode } from 'react';
import { IconButton } from './Button';
import s from './overlay.module.css';

export interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  /** Max width in px (default 520). */
  width?: number;
}

/** Centered modal. On phones prefer `Sheet` (which falls back to this on desktop). */
export function Dialog({ open, onOpenChange, title, description, children, footer, width }: DialogProps) {
  return (
    <R.Root open={open} onOpenChange={onOpenChange}>
      <R.Portal>
        <R.Overlay className={s.scrim} />
        <R.Content className={s.dialog} style={width ? ({ '--dialog-w': `${width}px` } as CSSProperties) : undefined} aria-describedby={undefined}>
          <div className={s.head}>
            <div className={s.titles}>
              <R.Title className={s.title}>{title}</R.Title>
              {description && <R.Description className={s.description}>{description}</R.Description>}
            </div>
            <R.Close asChild>
              <IconButton label="Close" icon={<X />} noTooltip />
            </R.Close>
          </div>
          <div className={s.body}>{children}</div>
          {footer && <div className={s.footer}>{footer}</div>}
        </R.Content>
      </R.Portal>
    </R.Root>
  );
}
