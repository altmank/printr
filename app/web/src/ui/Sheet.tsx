import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { Drawer } from 'vaul';
import { IconButton } from './Button';
import { Dialog } from './Dialog';
import s from './overlay.module.css';
import { useIsPhone } from './useMediaQuery';

export interface SheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  /** Phone snap points as fractions of the viewport (e.g. [0.5, 1]). Default: fit content. */
  snapPoints?: number[];
  /** Desktop dialog width. */
  width?: number;
  /** Keep the canvas interactive behind the sheet (inspector on phone). */
  modal?: boolean;
}

/** Bottom sheet on phones (vaul, drag to dismiss, snap points); a centered dialog on desktop. */
export function Sheet({ open, onOpenChange, title, description, children, footer, snapPoints, width, modal = true }: SheetProps) {
  const phone = useIsPhone();
  if (!phone) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange} title={title} description={description} footer={footer} width={width}>
        {children}
      </Dialog>
    );
  }
  return (
    <Drawer.Root open={open} onOpenChange={onOpenChange} modal={modal} {...(snapPoints ? { snapPoints } : {})}>
      <Drawer.Portal>
        {modal && <Drawer.Overlay className={s.sheetScrim} />}
        <Drawer.Content className={s.sheet} aria-describedby={undefined}>
          <div className={s.grabber} aria-hidden />
          <div className={s.head}>
            <div className={s.titles}>
              <Drawer.Title className={s.title}>{title}</Drawer.Title>
              {description && <Drawer.Description className={s.description}>{description}</Drawer.Description>}
            </div>
            <Drawer.Close asChild>
              <IconButton label="Close" icon={<X />} noTooltip />
            </Drawer.Close>
          </div>
          <div className={s.body}>{children}</div>
          {footer && <div className={s.footer}>{footer}</div>}
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
