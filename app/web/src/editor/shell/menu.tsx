import { DropdownMenu as RD } from 'radix-ui';
import type { MenuEntry, MenuItemSpec } from '@/ui';
import { cx } from '@/ui';
import o from '@/ui/overlay.module.css';
import { useEditor } from '../model/context';
import type { EditorState } from '../model/types';
import { action, isEnabled, labelOf, runAction, type ActionEnv } from './actions';
import { shortcutText } from './Shortcut';

/** A menu row for a registry action: label, icon, shortcut and enablement all come from the action. */
export function actionItem(id: string, env: ActionEnv, state: EditorState, opts: { shortcut?: boolean } = {}): MenuItemSpec {
  const a = action(id);
  const Icon = a.icon;
  const sc = opts.shortcut === false ? undefined : shortcutText(a.shortcut?.[0]);
  return {
    label: labelOf(a, state),
    ...(Icon ? { icon: <Icon aria-hidden /> } : {}),
    ...(sc ? { shortcut: sc } : {}),
    ...(a.id === 'delete' ? { danger: true } : {}),
    disabled: !isEnabled(a, state),
    onSelect: () => runAction(a, env),
  };
}

/** Action ids for the canvas context menu, by what was hit. */
export function contextMenuIds(state: EditorState, target: string | null, phone: boolean): (string | 'separator')[] {
  if (!target || state.selection.length === 0) return ['paste', 'selectAll', 'separator', 'zoomFit'];
  const text = state.selection.length === 1 && isEnabled(action('editText'), state);
  const head = text ? ['editText', 'separator'] : [];
  if (phone) {
    // Short enough for a thumb: stacking order lives in Style › Arrange; group only when it applies.
    const grouping = ['group', 'ungroup'].filter((id) => isEnabled(action(id), state));
    return [...head, 'duplicate', 'copy', 'paste', 'separator', ...grouping, 'lock', 'hide', 'separator', 'delete'];
  }
  return [...head, 'cut', 'copy', 'paste', 'duplicate', 'separator', 'forward', 'backward', 'front', 'back', 'separator', 'group', 'ungroup', 'lock', 'hide', 'separator', 'delete'];
}

export interface AnchoredMenuProps {
  /** Screen point (client px) to open at; null = closed. */
  at: { x: number; y: number } | null;
  onClose: () => void;
  items: MenuEntry[];
  label: string;
}

/** A dropdown menu anchored to a screen point (canvas right-click / long-press). Same look as `Menu` from '@/ui'. */
export function AnchoredMenu({ at, onClose, items, label }: AnchoredMenuProps) {
  return (
    <RD.Root open={at !== null} onOpenChange={(open) => !open && onClose()} modal={false}>
      <RD.Trigger asChild>
        <span aria-hidden style={{ position: 'fixed', left: at?.x ?? 0, top: at?.y ?? 0, width: 1, height: 1, pointerEvents: 'none' }} />
      </RD.Trigger>
      <RD.Portal>
        <RD.Content className={o.popover} align="start" sideOffset={2} collisionPadding={8} aria-label={label}>
          {items.map((it, i) => {
            if (it === 'separator') return <RD.Separator key={i} className={o.menuSep} />;
            if ('heading' in it)
              return (
                <RD.Label key={i} className={o.menuLabel}>
                  {it.heading}
                </RD.Label>
              );
            return (
              <RD.Item key={i} className={cx(o.menuItem, it.danger && o.menuDanger)} disabled={it.disabled} onSelect={it.onSelect}>
                {it.icon}
                {it.label}
                {it.shortcut && <span className={o.menuShortcut}>{it.shortcut}</span>}
              </RD.Item>
            );
          })}
        </RD.Content>
      </RD.Portal>
    </RD.Root>
  );
}

export interface CanvasMenuTarget {
  x: number;
  y: number;
  /** Element id under the pointer, or null for empty canvas. */
  target: string | null;
}

/** The canvas context menu (right-click on desktop, long-press on phone). Mount only while open. */
export function CanvasMenu({ env, at, phone, onClose }: { env: ActionEnv; at: CanvasMenuTarget; phone: boolean; onClose: () => void }) {
  const state = useEditor((st) => st);
  const items = contextMenuIds(state, at.target, phone).map((id) => (id === 'separator' ? id : actionItem(id, env, state, { shortcut: !phone })));
  return <AnchoredMenu at={at} onClose={onClose} items={items} label="Element actions" />;
}
