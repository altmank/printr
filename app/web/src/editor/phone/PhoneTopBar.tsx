import { ArrowLeft, Printer } from 'lucide-react';
import { useLocation } from 'wouter';
import { routes } from '@/app/routes';
import { Button, IconButton } from '@/ui';
import type { ActionEnv } from '../shell/actions';
import { DocName } from '../shell/DocName';
import s from './phone.module.css';

/** Compact top bar: back, name (tap to rename), Print. Undo/redo float at the bottom (UndoPill), in thumb reach. */
export function PhoneTopBar({ env }: { env: ActionEnv }) {
  const [, navigate] = useLocation();
  return (
    <header className={s.topbar}>
      <IconButton label="Back to labels" icon={<ArrowLeft />} noTooltip onClick={() => navigate(routes.home)} />
      <DocName className={s.name} />
      <Button variant="primary" size="sm" icon={<Printer />} className={s.print} onClick={env.print} data-testid="topbar-print">
        Print
      </Button>
    </header>
  );
}
