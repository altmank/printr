import { ContextMenu as RC, DropdownMenu as RD, Popover as RP } from 'radix-ui';
import type { ReactElement, ReactNode } from 'react';
import { cx } from './cx';
import s from './overlay.module.css';

export interface MenuItemSpec {
  label: string;
  icon?: ReactNode;
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}
export type MenuEntry = MenuItemSpec | 'separator' | { heading: string };

function entries<T extends typeof RD | typeof RC>(R: T, items: MenuEntry[]) {
  return items.map((it, i) => {
    if (it === 'separator') return <R.Separator key={i} className={s.menuSep} />;
    if ('heading' in it)
      return (
        <R.Label key={i} className={s.menuLabel}>
          {it.heading}
        </R.Label>
      );
    return (
      <R.Item key={i} className={cx(s.menuItem, it.danger && s.menuDanger)} disabled={it.disabled} onSelect={it.onSelect}>
        {it.icon}
        {it.label}
        {it.shortcut && <span className={s.menuShortcut}>{it.shortcut}</span>}
      </R.Item>
    );
  });
}

/** Dropdown menu from a trigger (e.g. "⋯" button). */
export function Menu({ trigger, items, align = 'end' }: { trigger: ReactElement; items: MenuEntry[]; align?: 'start' | 'center' | 'end' }) {
  return (
    <RD.Root>
      <RD.Trigger asChild>{trigger}</RD.Trigger>
      <RD.Portal>
        <RD.Content className={s.popover} align={align} sideOffset={6} collisionPadding={8}>
          {entries(RD, items)}
        </RD.Content>
      </RD.Portal>
    </RD.Root>
  );
}

/** Right-click (desktop) / long-press (touch) menu around any element. */
export function ContextMenu({ children, items }: { children: ReactElement; items: MenuEntry[] }) {
  return (
    <RC.Root>
      <RC.Trigger asChild>{children}</RC.Trigger>
      <RC.Portal>
        <RC.Content className={s.popover} collisionPadding={8}>
          {entries(RC, items)}
        </RC.Content>
      </RC.Portal>
    </RC.Root>
  );
}

export interface PopoverProps {
  trigger: ReactElement;
  children: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  padded?: boolean;
  className?: string;
}

export function Popover({ trigger, children, open, onOpenChange, side = 'bottom', align = 'start', padded = true, className }: PopoverProps) {
  return (
    <RP.Root {...(open !== undefined ? { open } : {})} {...(onOpenChange ? { onOpenChange } : {})}>
      <RP.Trigger asChild>{trigger}</RP.Trigger>
      <RP.Portal>
        <RP.Content className={cx(s.popover, padded && s.popoverPad, className)} side={side} align={align} sideOffset={6} collisionPadding={8}>
          {children}
        </RP.Content>
      </RP.Portal>
    </RP.Root>
  );
}
