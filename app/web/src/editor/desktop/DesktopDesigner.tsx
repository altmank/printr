import { useState, type ReactNode } from 'react';
import { cx } from '@/ui';
import { EditorCanvas } from '../canvas';
import { Inspector } from '../panels';
import { CanvasMenu, type CanvasMenuTarget } from '../shell/menu';
import { useDesignerShell } from '../shell/useDesignerShell';
import { LeftPanel } from './LeftPanel';
import { ToolRail } from './ToolRail';
import { TopBar } from './TopBar';
import s from './desktop.module.css';

export interface DesktopDesignerProps {
  /** Save indicator slot in the top bar (the screen wires autosave). */
  status?: ReactNode;
  /** Print flow. Without it, Print explains that printing is coming. */
  onPrint?: () => void;
}

/** Desktop designer (≥ 721 px): top bar, tool rail, left panel, canvas, inspector. */
export function DesktopDesigner({ status, onPrint }: DesktopDesignerProps) {
  const { env, overlays } = useDesignerShell(onPrint);
  const [panelOpen, setPanelOpen] = useState(true);
  const [menu, setMenu] = useState<CanvasMenuTarget | null>(null);

  return (
    <div className={cx(s.root, !panelOpen && s.panelClosed)}>
      <TopBar env={env} status={status} />
      <ToolRail env={env} panelOpen={panelOpen} onTogglePanel={() => setPanelOpen((o) => !o)} />
      {panelOpen && <LeftPanel />}
      <main className={s.canvas} aria-label="Canvas">
        <EditorCanvas rulers onContextMenu={(target, x, y) => setMenu({ target, x, y })} />
      </main>
      <aside className={s.inspector} aria-label="Inspector">
        <Inspector />
      </aside>
      {menu && <CanvasMenu env={env} at={menu} phone={false} onClose={() => setMenu(null)} />}
      {overlays}
    </div>
  );
}
