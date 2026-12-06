import { Braces, Layers, Plus, SlidersHorizontal, type LucideIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Sheet, cx } from '@/ui';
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

/** Sheet detents: peek, half, full (fractions of the viewport). */
const SNAPS = [0.3, 0.6, 1];
/** Bottom toolbar height without the safe area (design/system.md). */
const TOOLBAR_H = 64;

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
  const [menu, setMenu] = useState<CanvasMenuTarget | null>(null);
  const toggle = (t: Tab) => {
    if (tab === t) return setTab(null);
    setShown(t);
    setTab(t);
  };

  // Keep the label clear of the peeking sheet (it covers the toolbar plus a bit more).
  const peek = tab && typeof window !== 'undefined' ? Math.max(0, Math.round(window.innerHeight * (SNAPS[0] ?? 0)) - TOOLBAR_H) : 0;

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
    <div className={s.root}>
      <PhoneTopBar env={env} />
      <main className={s.canvas} aria-label="Canvas">
        <EditorCanvas insets={{ top: 0, right: 0, bottom: peek, left: 0 }} onContextMenu={(target, x, y) => setMenu({ target, x, y })} />
        {!editingTextId && <UndoPill env={env} bottom={peek} />}
      </main>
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
      <Sheet open={tab !== null} onOpenChange={(o) => !o && setTab(null)} title={TITLES[shown]} snapPoints={SNAPS} modal={false}>
        {body[shown]}
      </Sheet>
      {editingTextId && <FormatBar id={editingTextId} />}
      {menu && <CanvasMenu env={env} at={menu} phone onClose={() => setMenu(null)} />}
      {overlays}
    </div>
  );
}
