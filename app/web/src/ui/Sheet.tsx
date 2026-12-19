import { X } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { Drawer } from 'vaul';
import { IconButton } from './Button';
import { cx } from './cx';
import { Dialog } from './Dialog';
import s from './overlay.module.css';
import { useBackHandler } from './useBackHandler';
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
  /**
   * Phone: dock the sheet inside this element instead of the viewport (it must be positioned and clip its overflow).
   * The sheet fills it at full height and snap points are fractions of its height, so chrome outside stays usable.
   */
  container?: HTMLElement | null;
  /** Controlled snap point (one of `snapPoints`). */
  activeSnapPoint?: number | null;
  onActiveSnapPointChange?: (snap: number) => void;
}

/** Bottom sheet on phones (vaul, drag to dismiss, snap points); a centered dialog on desktop. */
export function Sheet({
  open, onOpenChange, title, description, children, footer, snapPoints, width, modal = true, container, activeSnapPoint, onActiveSnapPointChange,
}: SheetProps) {
  const phone = useIsPhone();
  // vaul keeps Radix's modal dialog underneath, which turns pointer events off on <body> while open. Non-modal sheets
  // (the phone designer's panels) must leave the page usable: vaul re-enables them only for uncontrolled opens.
  useEffect(() => {
    if (!phone || modal || !open) return;
    const id = requestAnimationFrame(() => (document.body.style.pointerEvents = ''));
    return () => cancelAnimationFrame(id);
  }, [phone, modal, open]);
  // Android back closes the sheet rather than leaving the screen under it.
  useBackHandler(phone && open, () => {
    onOpenChange(false);
    return true;
  });
  if (!phone) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange} title={title} description={description} footer={footer} width={width}>
        {children}
      </Dialog>
    );
  }
  return (
    <Drawer.Root
      open={open}
      onOpenChange={onOpenChange}
      modal={modal}
      {...(snapPoints ? { snapPoints } : {})}
      {...(container ? { container, repositionInputs: false } : {})}
      {...(activeSnapPoint !== undefined ? { activeSnapPoint } : {})}
      {...(onActiveSnapPointChange ? { setActiveSnapPoint: (p: number | string | null) => typeof p === 'number' && onActiveSnapPointChange(p) } : {})}
    >
      <Drawer.Portal>
        {modal && <Drawer.Overlay className={s.sheetScrim} />}
        <Drawer.Content className={cx(s.sheet, container && s.sheetDocked)} aria-describedby={undefined}>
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
