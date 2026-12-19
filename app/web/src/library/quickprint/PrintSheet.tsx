/**
 * The one-tap print sheet: a preset, a history entry or a pinned preset prints from here without the form. It shows
 * the label as it will print, its telling values and copies, then Print, or "Edit first" for Quick print pre-filled.
 * Printing is never silent: every one-tap print passes through this sheet. Mounted once (App) as <PrintSheetHost />.
 */
import type { FieldValues, MediaSpec, Template } from '@p1l/core';
import { PencilLine, Printer } from 'lucide-react';
import { useEffect, useMemo, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { getSettings } from '@/app/settings';
import type { HistoryStock } from '@/library/store';
import { PrintProgress, usePrinter, type PrintHandle } from '@/printer';
import { labelDims, renderLabel } from '@/render';
import { Button, LabelThumb, Sheet, Stepper, toast } from '@/ui';
import { recordPrinted, renderJob } from './job';
import { MAX_COPIES, initialValues, invalidReason, labelCount } from './logic';
import { stockMedia } from './stock';
import { tellingValues } from './values';
import s from './PrintSheet.module.css';

export interface PrintRequest {
  readonly template: Template;
  /** Library id: its last values and History are updated after the print. */
  readonly labelId?: string | undefined;
  readonly name: string;
  readonly values: FieldValues;
  /** Quiet line under the title: "Preset · Kitchen freezer", "Printed 2 Dec". */
  readonly context?: string | undefined;
  /** Stock to print on: re-resolved from the user's rolls; `stock.media` is the fallback. */
  readonly stock?: HistoryStock | undefined;
  readonly copies?: number | undefined;
  /** "Edit first": open Quick print pre-filled. */
  readonly onEdit: () => void;
}

let current: PrintRequest | null = null;
const listeners = new Set<() => void>();
const setCurrent = (r: PrintRequest | null) => {
  current = r;
  listeners.forEach((l) => l());
};

/** Ask to print a label with set values (confirm sheet). */
export function openPrintSheet(req: PrintRequest): void {
  setCurrent(req);
}

function useRequest() {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => current,
    () => null,
  );
}

function resolveStock(req: PrintRequest): { media: MediaSpec | undefined; stock: HistoryStock | undefined } {
  if (!req.stock) return { media: undefined, stock: undefined };
  const media = stockMedia(req.template, req.stock.key, getSettings().rolls) ?? req.stock.media;
  return { media, stock: { ...req.stock, media } };
}

export function PrintSheetHost() {
  const req = useRequest();
  const printer = usePrinter();
  const [handle, setHandle] = useState<PrintHandle | null>(null);
  return (
    <>
      {req && (
        <PrintSheet
          key={`${req.labelId ?? ''}:${JSON.stringify(req.values)}`}
          req={req}
          onClose={() => setCurrent(null)}
          onPrint={(h) => {
            setCurrent(null);
            setHandle(h);
          }}
          print={printer.print}
        />
      )}
      {handle && <PrintProgress handle={handle} variant="sheet" onClose={() => setHandle(null)} />}
    </>
  );
}

function PrintSheet({
  req, onClose, onPrint, print,
}: {
  req: PrintRequest;
  onClose: () => void;
  onPrint: (h: PrintHandle) => void;
  print: ReturnType<typeof usePrinter>['print'];
}) {
  const [copies, setCopies] = useState(req.copies ?? 1);
  const [busy, setBusy] = useState(false);
  const values = useMemo(() => initialValues(req.template.fields, req.values, new Date()), [req]);
  const { media, stock } = useMemo(() => resolveStock(req), [req]);
  const dims = labelDims(media ?? req.template.media);
  const reason = invalidReason(req.template, values);
  const telling = tellingValues(req.template, values).join(' · ');

  const [preview, setPreview] = useState<HTMLCanvasElement | null>(null);
  useEffect(() => {
    let live = true;
    renderLabel(req.template, values, { scale: 2, media, copyIndex: 0, copies: 1 })
      .then((r) => live && setPreview(r.canvas))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [req.template, values, media]);

  const run = async () => {
    setBusy(true);
    try {
      const job = await renderJob(req.template, values, copies, media);
      const h = print(job.bitmaps, { media: dims.info, copies: job.copies });
      onPrint(h);
      void h.done.then((status) => {
        if (status !== 'done') return;
        recordPrinted({ labelId: req.labelId, name: req.name, template: req.template, values, count: job.count, stock });
      });
    } catch (e) {
      toast.error("Couldn't draw the label", { description: e instanceof Error ? e.message : String(e) });
      setBusy(false);
    }
  };

  const edit = () => {
    onClose();
    req.onEdit();
  };

  return (
    <Sheet
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Print “${req.name}”?`}
      description={req.context}
      width={440}
      footer={
        <>
          <Button icon={<PencilLine />} onClick={edit}>
            Edit first
          </Button>
          <Button variant="primary" icon={<Printer />} loading={busy} disabled={!!reason} onClick={() => void run()}>
            Print {labelCount(copies)}
          </Button>
        </>
      }
    >
      <div className={s.body}>
        <div className={s.stage}>
          <div className={s.paper} style={{ aspectRatio: `${dims.width} / ${dims.height}`, '--ar': dims.width / dims.height } as CSSProperties}>
            <LabelThumb widthDots={dims.width} heightDots={dims.height} src={preview} alt={`Preview of ${req.name}`} />
          </div>
        </div>
        {(telling || stock) && (
          <p className={s.values}>
            {telling}
            {stock && <span className={s.stock}>{telling ? ' · ' : ''}on {stock.label}</span>}
          </p>
        )}
        {reason && (
          <p className={s.reason} role="status">
            {reason}.
          </p>
        )}
        <div className={s.copies}>
          <span className={s.copiesLabel}>Copies</span>
          <Stepper aria-label="Copies" value={copies} onChange={setCopies} min={1} max={MAX_COPIES} />
        </div>
      </div>
    </Sheet>
  );
}
