/**
 * `#/print/:id`: quick print a bundled template or a saved label. Header (back, name, size, favorite, edit, printer)
 * over the QuickPrintPanel; on phone the preview sticks to the top and the Print bar is fixed to the bottom.
 */
import { ArrowLeft, FileQuestion, Pencil, Star } from 'lucide-react';
import { useState } from 'react';
import { useLocation } from 'wouter';
import { routes } from '@/app/routes';
import { isSavedId, labelStore, useLabels, usePrints, usePrintStats, useStoreReady } from '@/library/store';
import { AgentStatus } from '@/app/AgentStatus';
import { PrinterChip } from '@/printer';
import { labelDims } from '@/render';
import { getCatalogEntry, useCatalog } from '@/library/catalog';
import { Badge, Button, EmptyState, IconButton, toast, useIsPhone } from '@/ui';
import { ago } from '../browse/meta';
import { usePrefill } from './handoff';
import { QuickPrintPanel } from './QuickPrintPanel';
import s from './QuickPrintScreen.module.css';

export function QuickPrintScreen({ id }: { id: string }) {
  const ready = useStoreReady();
  const [, navigate] = useLocation();
  const phone = useIsPhone();
  useLabels(); // a renamed or deleted label re-renders the screen
  usePrints(); // favorite state
  useCatalog(); // synced templates update quietly
  const [opening, setOpening] = useState(false);
  const prefill = usePrefill(id);
  const stats = usePrintStats(id);

  if (!ready) return <div className={s.screen} aria-busy="true" />;

  const template = labelStore.resolveTemplate(id);
  const source = getCatalogEntry(id)?.source?.name;
  if (!template) {
    return (
      <div className={s.screen}>
        <div className={s.notFound}>
          <EmptyState
            icon={<FileQuestion />}
            title="Label not found"
            action={
              <Button variant="primary" icon={<ArrowLeft />} onClick={() => navigate(routes.home)}>
                Back to library
              </Button>
            }
          >
            It may have been deleted, or the link is out of date.
          </EmptyState>
        </div>
      </div>
    );
  }

  const dims = labelDims(template.media);
  const favorite = labelStore.isFavorite(id);
  const saved = isSavedId(id);

  const editInDesigner = async () => {
    if (saved) {
      navigate(routes.edit(id));
      return;
    }
    setOpening(true);
    try {
      const copy = await labelStore.duplicateTemplate(id);
      navigate(routes.edit(copy));
    } catch (e) {
      toast.error("Couldn't copy the template", { description: e instanceof Error ? e.message : String(e) });
      setOpening(false);
    }
  };
  const editLabel = saved ? 'Edit in designer' : 'Copy and edit in designer';

  return (
    <div className={s.screen}>
      <header className={s.header}>
        <IconButton label="Back to library" icon={<ArrowLeft />} onClick={() => navigate(routes.home)} />
        <div className={s.title}>
          <h1 className={s.name}>{template.name}</h1>
          <span className={s.badges}>
            <Badge>{dims.label}</Badge>
            {dims.experimental && <Badge tone="warning">experimental</Badge>}
            {source && <span className={s.source}>from {source}</span>}
          </span>
          {stats && (
            <span className={s.stats} title={new Date(stats.lastAt).toLocaleString()}>
              Printed {stats.count === 1 ? 'once' : `${stats.count} times`} · last {ago(stats.lastAt, Date.now())}
            </span>
          )}
        </div>
        <div className={s.actions}>
          <IconButton
            label={favorite ? 'Remove from favorites' : 'Add to favorites'}
            icon={<Star className={favorite ? s.starOn : undefined} />}
            pressed={favorite}
            onClick={() => void labelStore.setFavorite(id, !favorite)}
          />
          {phone ? (
            <IconButton label={editLabel} icon={<Pencil />} disabled={opening} onClick={() => void editInDesigner()} />
          ) : (
            <Button variant="ghost" icon={<Pencil />} loading={opening} title={saved ? undefined : 'Edits a copy in My labels'} onClick={() => void editInDesigner()}>
              Edit in designer
            </Button>
          )}
          <AgentStatus />
          <PrinterChip />
        </div>
      </header>
      <main className={s.main}>
        <QuickPrintPanel
          key={`${id}:${prefill?.seq ?? 0}`}
          template={template}
          templateId={id}
          phone={phone}
          className={s.panel}
          presets
          initialValues={prefill?.values}
          initialStock={prefill?.stockKey}
        />
      </main>
    </div>
  );
}
