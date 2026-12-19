import { Braces, Layers, Plus, SlidersHorizontal, type LucideIcon } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Sheet, cx, useBackHandler } from '@/ui';
import { EditorCanvas } from '../canvas';
import { useEditor } from '../model/context';
import { FieldsPanel, InsertPanel, Inspector, LayersPanel } from '../panels';
import { CanvasMenu, type CanvasMenuTarget } from '../shell/menu';
import { useDesignerShell } from '../shell/useDesignerShell';
import { FormatBar } from './FormatBar';
import { MoreSection } from './MoreSection';
import { PhoneTopBar } from './PhoneTopBar';
import { useClearStraySelection } from './straySelection';
import { UndoPill } from './UndoPill';
import s from './phone.module.css';

type Tab = 'insert' | 'style' | 'fields' | 'layers';

const TABS: { id: Tab; label: string; icon: LucideIcon }[] = [
  { id: 'insert', label: 'Insert', icon: Plus },
  { id: 'style', label: 'Style', icon: SlidersHorizontal },
  { id: 'fields', label: 'Fields', icon: Braces },
  { id: 'layers', label: 'Layers', icon: Layers },
];

const TITLES: Record<Tab, string> = { insert: 'Insert', style: 'Style', fields: 'Fields', layers: 'Layers and label' };

/** Sheet detents as fractions of the canvas area (between the top bar and the toolbar): peek, half, full. */
const PEEK = 0.28;
const HALF = 0.55;
const FULL = 1;
/** Room the undo pill takes above an open sheet, kept clear of the label. */
const PILL_H = 56;

export interface PhoneDesignerProps {
  /** Print flow. Without it, Print explains that printing is coming. */
  onPrint?: () => void;
}

/** Phone designer (≤ 720 px): canvas first, compact top bar, bottom toolbar that opens non-modal sheets. */
export function PhoneDesigner({ onPrint }: PhoneDesignerProps) {
  const { env, overlays } = useDesignerShell(onPrint);
  useClearStraySelection();
  const editingTextId = useEditor((st) => st.editingTextId);
  const [tab, setTab] = useState<Tab | null>(null);
  // The last opened tab keeps its content while the sheet animates out.
  const [shown, setShown] = useState<Tab>('insert');
  const [snap, setSnap] = useState(HALF);
  const [menu, setMenu] = useState<CanvasMenuTarget | null>(null);
  // The sheet docks in this host over the canvas, so the top bar and the toolbar stay usable while it is open.
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const hostH = useHeight(host);
  const keyboard = useKeyboardOpen();
  // Android back: close the long-press menu, then finish inline text editing (an open sheet closes itself first).
  useBackHandler(menu !== null || editingTextId !== null, () => {
    if (menu) setMenu(null);
    else env.store.setUi({ editingTextId: null });
    return true;
  });
  const toggle = (t: Tab) => {
    if (tab === t) return setTab(null);
    if (tab === null) setSnap(HALF);
    setShown(t);
    setTab(t);
  };

  // Something was just inserted from a full-height Insert sheet: lower it to half so the new element shows.
  const selection = useEditor((st) => st.selection);
  useEffect(() => {
    if (tab === 'insert' && selection.length > 0) setSnap((p) => Math.min(p, HALF));
    // Only a new selection counts, not reopening the tab.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selection]);

  // A new array when the host resizes (keyboard, rotation) makes the sheet re-measure its detents.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const snaps = useMemo(() => [PEEK, HALF, FULL], [hostH]);
  // Keep the label clear of the sheet; at full height the canvas is covered anyway, so keep the half-height framing.
  const bottom = tab && hostH > 0 ? Math.round(hostH * Math.min(snap, HALF)) : 0;

  const body: Record<Tab, ReactNode> = {
    insert: <InsertPanel />,
    style: <Inspector />,
    fields: <FieldsPanel />,
    layers: (
      <>
        <LayersPanel />
        <MoreSection env={env} />
      </>
    ),
  };

  return (
    <div className={cx(s.root, keyboard && s.keyboard)}>
      <PhoneTopBar env={env} />
      <main className={s.canvas} aria-label="Canvas">
        <EditorCanvas insets={{ top: 0, right: 0, bottom: bottom ? bottom + PILL_H : 0, left: 0 }} onContextMenu={(target, x, y) => setMenu({ target, x, y })} />
        {!editingTextId && <UndoPill env={env} bottom={bottom} />}
      </main>
      <div className={s.sheetHost} ref={setHost} />
      <nav className={s.toolbar} aria-label="Designer panels">
        {TABS.map((t) => {
          const Icon = t.icon;
          const on = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              className={cx(s.tab, on && s.tabOn)}
              aria-pressed={on}
              data-testid={`phone-tab-${t.id}`}
              onClick={() => toggle(t.id)}
            >
              <Icon aria-hidden />
              <span>{t.label}</span>
            </button>
          );
        })}
      </nav>
      <Sheet
        open={tab !== null && host !== null}
        onOpenChange={(o) => !o && setTab(null)}
        title={TITLES[shown]}
        snapPoints={snaps}
        activeSnapPoint={snap}
        onActiveSnapPointChange={setSnap}
        container={host}
        modal={false}
      >
        {body[shown]}
      </Sheet>
      {editingTextId && <FormatBar id={editingTextId} keyboard={keyboard} />}
      {menu && <CanvasMenu env={env} at={menu} phone onClose={() => setMenu(null)} />}
      {overlays}
    </div>
  );
}

/** Height of an element, kept up to date. */
function useHeight(el: HTMLElement | null): number {
  const [h, setH] = useState(0);
  useEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver(() => setH(el.getBoundingClientRect().height));
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return h;
}

const TYPING = 'input:not([type=checkbox], [type=radio], [type=range], [type=color], [type=file]), textarea, [contenteditable="true"]';
/** A height loss bigger than this (CSS px) means a soft keyboard, not a browser bar. */
const KEYBOARD_MIN = 120;

/**
 * True while the soft keyboard is up: a text field has focus and the window (Android WebView) or the visual viewport
 * (mobile browsers) lost keyboard-sized height. Focus alone is not enough: Android's back key hides the keyboard but
 * leaves the field focused.
 */
function useKeyboardOpen(): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let width = window.innerWidth;
    let full = window.innerHeight;
    const update = () => {
      if (window.innerWidth !== width) {
        // Rotated or resized: start over.
        width = window.innerWidth;
        full = window.innerHeight;
      }
      full = Math.max(full, window.innerHeight);
      const vv = window.visualViewport;
      const shown = vv ? Math.min(window.innerHeight, vv.height) : window.innerHeight;
      const el = document.activeElement;
      setOpen(!!el && el.matches(TYPING) && full - shown > KEYBOARD_MIN);
    };
    const vv = window.visualViewport;
    document.addEventListener('focusin', update);
    document.addEventListener('focusout', update);
    window.addEventListener('resize', update);
    vv?.addEventListener('resize', update);
    return () => {
      document.removeEventListener('focusin', update);
      document.removeEventListener('focusout', update);
      window.removeEventListener('resize', update);
      vv?.removeEventListener('resize', update);
    };
  }, []);
  return open;
}
