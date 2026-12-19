import { AlignCenter, AlignLeft, AlignRight, Bold, Minus, Plus } from 'lucide-react';
import type { PointerEvent } from 'react';
import { Button, cx, IconButton } from '@/ui';
import { update } from '../model/commands';
import { useEditor, useEditorStore } from '../model/context';
import { findElement } from '../model/tree';
import { DEFAULT_TEXT_SIZE, isBold, stepSize } from './textFormat';
import { useVisualViewport } from './useVisualViewport';
import s from './phone.module.css';

const ALIGNS = [
  { value: 'left', label: 'Align left', icon: AlignLeft },
  { value: 'center', label: 'Align centre', icon: AlignCenter },
  { value: 'right', label: 'Align right', icon: AlignRight },
] as const;

/** Keep focus in the text being edited: buttons act on pointer-down without blurring it. */
const keepFocus = (e: PointerEvent) => e.preventDefault();

/**
 * Slim format bar docked above the soft keyboard while a text is edited inline. With the keyboard down (Android back
 * hides it but editing goes on) it takes the panel toolbar's place, at the toolbar's full height.
 */
export function FormatBar({ id, keyboard = true }: { id: string; keyboard?: boolean }) {
  const store = useEditorStore();
  const el = useEditor((st) => findElement(st.doc, id));
  const vp = useVisualViewport(true);
  if (el?.type !== 'text') return null;

  const bold = isBold(el.weight);
  const size = el.size ?? DEFAULT_TEXT_SIZE;
  const align = el.align ?? 'left';
  const set = (patch: Record<string, unknown>, label: string, coalesce?: string) =>
    update(store, [id], patch, { label, ...(coalesce ? { coalesce } : {}) });

  return (
    <div className={cx(s.formatBar, !keyboard && s.formatBarDocked)} style={{ bottom: vp.occluded }} role="toolbar" aria-label="Text format" onPointerDown={keepFocus}>
      <IconButton label="Bold" icon={<Bold />} pressed={bold} noTooltip onClick={() => set({ weight: bold ? 'regular' : 'bold' }, 'Bold')} />
      <span className={s.formatSep} aria-hidden />
      {ALIGNS.map((a) => {
        const Icon = a.icon;
        return (
          <IconButton key={a.value} label={a.label} icon={<Icon />} pressed={align === a.value} noTooltip onClick={() => set({ align: a.value }, 'Align text')} />
        );
      })}
      <span className={s.formatSep} aria-hidden />
      <IconButton label="Smaller text" icon={<Minus />} noTooltip onClick={() => set({ size: stepSize(size, -1) }, 'Text size', 'fmt-size')} />
      <span className={s.formatSize} aria-label={`Text size ${size / 8} mm`}>
        {size / 8}
        <small>mm</small>
      </span>
      <IconButton label="Larger text" icon={<Plus />} noTooltip onClick={() => set({ size: stepSize(size, 1) }, 'Text size', 'fmt-size')} />
      <Button
        variant="primary"
        className={s.formatDone}
        onClick={() => {
          // Blur first so the inline editor commits, then leave edit mode.
          (document.activeElement as HTMLElement | null)?.blur();
          store.endBurst();
          store.setUi({ editingTextId: null });
        }}
      >
        Done
      </Button>
    </div>
  );
}
