import { Maximize, Redo2, Undo2 } from 'lucide-react';
import { IconButton } from '@/ui';
import { useEditor } from '../model/context';
import { action, labelOf, runAction, type ActionEnv } from '../shell/actions';
import s from './phone.module.css';

/** Undo/redo (and zoom to fit, after a pinch) floating at the bottom-left of the canvas, in thumb reach, above the sheet. */
export function UndoPill({ env, bottom }: { env: ActionEnv; bottom: number }) {
  const canUndo = useEditor((st) => st.canUndo);
  const canRedo = useEditor((st) => st.canRedo);
  const undoLabel = useEditor((st) => labelOf(action('undo'), st));
  const redoLabel = useEditor((st) => labelOf(action('redo'), st));
  return (
    <div className={s.undoPill} style={{ bottom: bottom + 12 }} role="group" aria-label="History">
      <IconButton label={undoLabel} icon={<Undo2 />} noTooltip disabled={!canUndo} onClick={() => runAction(action('undo'), env)} data-testid="topbar-undo" />
      <IconButton label={redoLabel} icon={<Redo2 />} noTooltip disabled={!canRedo} onClick={() => runAction(action('redo'), env)} data-testid="topbar-redo" />
      <span className={s.pillDivider} aria-hidden />
      <IconButton label="Zoom to fit" icon={<Maximize />} noTooltip onClick={() => runAction(action('zoomFit'), env)} data-testid="phone-zoom-fit" />
    </div>
  );
}
