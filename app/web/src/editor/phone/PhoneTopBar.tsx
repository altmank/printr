import { ArrowLeft, Printer, Redo2, Undo2 } from 'lucide-react';
import { useLocation } from 'wouter';
import { routes } from '@/app/routes';
import { Button, IconButton } from '@/ui';
import { useEditor } from '../model/context';
import { action, labelOf, runAction, type ActionEnv } from '../shell/actions';
import { DocName } from '../shell/DocName';
import s from './phone.module.css';

/** Compact top bar: back, name (tap to rename), undo/redo, Print. */
export function PhoneTopBar({ env }: { env: ActionEnv }) {
  const [, navigate] = useLocation();
  const canUndo = useEditor((st) => st.canUndo);
  const canRedo = useEditor((st) => st.canRedo);
  const undoLabel = useEditor((st) => labelOf(action('undo'), st));
  const redoLabel = useEditor((st) => labelOf(action('redo'), st));
  return (
    <header className={s.topbar}>
      <IconButton label="Back to labels" icon={<ArrowLeft />} noTooltip onClick={() => navigate(routes.home)} />
      <DocName className={s.name} />
      <IconButton label={undoLabel} icon={<Undo2 />} noTooltip disabled={!canUndo} onClick={() => runAction(action('undo'), env)} data-testid="topbar-undo" />
      <IconButton label={redoLabel} icon={<Redo2 />} noTooltip disabled={!canRedo} onClick={() => runAction(action('redo'), env)} data-testid="topbar-redo" />
      <Button variant="primary" icon={<Printer />} className={s.print} onClick={env.print} data-testid="topbar-print">
        Print
      </Button>
    </header>
  );
}
