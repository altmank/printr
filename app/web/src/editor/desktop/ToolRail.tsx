import { Keyboard, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { IconButton } from '@/ui';
import { useEditor } from '../model/context';
import { action, activateTool, TOOLS, type ActionEnv } from '../shell/actions';
import { shortcutText } from '../shell/Shortcut';
import s from './desktop.module.css';

/** Left 52 px rail: tools on top, panel toggle and shortcuts at the bottom. */
export function ToolRail({ env, panelOpen, onTogglePanel }: { env: ActionEnv; panelOpen: boolean; onTogglePanel: () => void }) {
  const tool = useEditor((st) => st.tool);
  return (
    <nav className={s.rail} aria-label="Tools">
      {TOOLS.map((t) => {
        const Icon = t.icon;
        return (
          <IconButton
            key={t.tool}
            label={t.label}
            shortcut={shortcutText(t.key)}
            icon={<Icon />}
            size="lg"
            tooltipSide="right"
            pressed={tool === t.tool}
            onClick={() => activateTool(env, t.tool)}
            data-testid={`tool-${t.tool}`}
          />
        );
      })}
      <div className={s.railFoot}>
        <IconButton
          label={panelOpen ? 'Hide panel' : 'Show panel'}
          icon={panelOpen ? <PanelLeftClose /> : <PanelLeftOpen />}
          size="lg"
          tooltipSide="right"
          aria-expanded={panelOpen}
          onClick={onTogglePanel}
        />
        <IconButton
          label="Keyboard shortcuts"
          shortcut={shortcutText(action('cheatsheet').shortcut?.[0])}
          icon={<Keyboard />}
          size="lg"
          tooltipSide="right"
          onClick={env.openCheatSheet}
        />
      </div>
    </nav>
  );
}
