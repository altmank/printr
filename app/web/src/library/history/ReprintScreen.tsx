/**
 * `#/history/:id`: Quick print for a history entry whose label changed (or is gone) since: the template as printed,
 * the values as printed, on the same stock. Printing records a new history entry (and the label's last values when
 * it still exists).
 */
import { ArrowLeft, FileQuestion, History as HistoryIcon } from 'lucide-react';
import { useLocation } from 'wouter';
import { routes } from '@/app/routes';
import { useHistory } from '@/library/store';
import { AgentStatus } from '@/app/AgentStatus';
import { PrinterChip } from '@/printer';
import { labelDims } from '@/render';
import { Badge, Button, EmptyState, IconButton, useIsPhone } from '@/ui';
import { QuickPrintPanel } from '../quickprint/QuickPrintPanel';
import s from '../quickprint/QuickPrintScreen.module.css';

export function ReprintScreen({ id }: { id: string }) {
  const [, navigate] = useLocation();
  const phone = useIsPhone();
  const entry = useHistory().find((e) => e.id === id);

  if (!entry) {
    return (
      <div className={s.screen}>
        <div className={s.notFound}>
          <EmptyState
            icon={<FileQuestion />}
            title="Not in history"
            action={
              <Button variant="primary" icon={<HistoryIcon />} onClick={() => navigate(routes.history)}>
                Back to history
              </Button>
            }
          >
            This print was removed from history.
          </EmptyState>
        </div>
      </div>
    );
  }

  const dims = labelDims(entry.template.media);
  const when = new Date(entry.printedAt).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  return (
    <div className={s.screen}>
      <header className={s.header}>
        <IconButton label="Back to history" icon={<ArrowLeft />} onClick={() => navigate(routes.history)} />
        <div className={s.title}>
          <h1 className={s.name}>{entry.name}</h1>
          <span className={s.badges}>
            <Badge>{dims.label}</Badge>
          </span>
          <span className={s.stats}>As printed {when}</span>
        </div>
        <div className={s.actions}>
          <AgentStatus />
          <PrinterChip />
        </div>
      </header>
      <main className={s.main}>
        <QuickPrintPanel
          key={entry.id}
          template={entry.template}
          templateId={entry.labelId}
          phone={phone}
          className={s.panel}
          initialValues={entry.values}
          initialStock={entry.stock?.key}
        />
      </main>
    </div>
  );
}
