/**
 * Quick print state: form values, copies, counter steps, the debounced live preview and the print run.
 * Pure rules live in `./logic.ts`; this hook wires them to the store, the renderer and the printer.
 */
import type { Field, FieldValue, FieldValues, MediaSpec, Template } from '@p1l/core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { labelStore, type HistoryStock } from '@/library/store';
import { usePrinter, type PrintHandle } from '@/printer';
import { labelDims, renderLabel } from '@/render';
import { recordPrinted, renderJob, type RenderedJob } from './job';
import { stickBands, toast, type StickBand } from '@/ui';
import {
  MAX_COPIES, clearedValues, counterRange, defaultValues, emptyRequired, initialValues, invalidReason, labelCount,
  needsPerCopy, overflowWarnings, drawProblems, sameValues, usedCounters, withSteps, type OverflowWarning,
} from './logic';

const PREVIEW_DEBOUNCE_MS = 120;

export interface QuickPrintPreview {
  readonly canvas: HTMLCanvasElement;
  readonly warnings: readonly OverflowWarning[];
  /** What the renderer couldn't draw (unknown icon, image not loaded, QR too long), once each. */
  readonly problems: readonly string[];
  /** Full-width black bands ("may stick" hint), rows of the previewed bitmap. */
  readonly stick: readonly StickBand[];
  /** The previewed bitmap's height in dots (what `stick` rows count against). */
  readonly heightDots: number;
}

export interface UseQuickPrintOptions {
  template: Template;
  /** Store id (bundled template or saved label). Without it nothing is remembered (showcase, previews). */
  templateId?: string | undefined;
  /** No printer: render the bitmaps and say so in a toast. */
  dryRun?: boolean | undefined;
  /** Integer device pixels per dot for the preview canvas; 0 until the preview box is measured (no render). */
  previewScale: number;
  /** Other stock than the template's own (see `./stock`). */
  media?: MediaSpec | undefined;
  /** The chosen stock as History shows it (with `media`). */
  stock?: Omit<HistoryStock, 'media'> | undefined;
  /** Start from these values instead of the label's last ones (a reprint from History, a preset). */
  initialValues?: FieldValues | undefined;
}

export type PreviewCopy = 'first' | 'last';

interface Job extends RenderedJob {
  readonly values: FieldValues;
}

export function useQuickPrint({ template, templateId, dryRun, previewScale, media, stock, initialValues: start }: UseQuickPrintOptions) {
  const printer = usePrinter();
  const [source, setSource] = useState({ template, templateId });
  const [values, setValues] = useState<Record<string, FieldValue>>(() =>
    initialValues(template.fields, start ?? (templateId ? labelStore.lastValues(templateId) : undefined), new Date()),
  );
  const [copies, setCopiesState] = useState(1);
  const [steps, setSteps] = useState<Record<string, number>>({});
  const [previewCopy, setPreviewCopy] = useState<PreviewCopy>('first');
  // Required fields a Clear left empty: shown as required, not as errors, until the user edits them.
  const [quiet, setQuiet] = useState<ReadonlySet<string>>(() => new Set());

  // A different template (or id): start over with its own values.
  if (source.template !== template || source.templateId !== templateId) {
    setSource({ template, templateId });
    setValues(initialValues(template.fields, start ?? (templateId ? labelStore.lastValues(templateId) : undefined), new Date()));
    setSteps({});
    setCopiesState(1);
    setPreviewCopy('first');
    setQuiet(new Set());
  }

  const effective = useMemo(() => withSteps(template, steps), [template, steps]);
  const dims = useMemo(() => labelDims(media ?? template.media), [media, template.media]);
  const perCopy = useMemo(() => needsPerCopy(effective), [effective]);
  const counters = useMemo(() => usedCounters(effective), [effective]);
  const ranges = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of counters) m.set(c.id, counterRange(effective, values, c.id, copies));
    return m;
  }, [counters, effective, values, copies]);
  const reason = useMemo(() => invalidReason(effective, values), [effective, values]);

  const setValue = useCallback((id: string, v: FieldValue) => {
    setValues((cur) => ({ ...cur, [id]: v }));
    setQuiet((q) => (q.has(id) ? new Set([...q].filter((x) => x !== id)) : q));
  }, []);
  /** Replace the form with a value set (a preset): fields it lacks get their defaults. */
  const applyValues = useCallback((vals: FieldValues) => {
    setValues(initialValues(template.fields, vals, new Date()));
    setQuiet(new Set());
  }, [template.fields]);

  // Clear and Reset replace every value at once, with Undo in the toast. Presets are never touched.
  const replaceAll = useCallback(
    (next: Record<string, FieldValue>, nextQuiet: ReadonlySet<string>, message: string) => {
      const before = values;
      const beforeQuiet = quiet;
      setValues(next);
      setQuiet(nextQuiet);
      toast(message, {
        action: {
          label: 'Undo',
          onClick: () => {
            setValues(before);
            setQuiet(beforeQuiet);
          },
        },
      });
    },
    [values, quiet],
  );
  const fieldList = template.fields;
  const clearAll = useCallback(() => {
    const next = clearedValues(fieldList, values);
    replaceAll(next, emptyRequired(fieldList, next), 'Cleared');
  }, [fieldList, values, replaceAll]);
  const defaults = useMemo(() => defaultValues(fieldList, values, new Date()), [fieldList, values]);
  const resetToDefaults = useCallback(() => replaceAll(defaults, new Set(), 'Reset to defaults'), [defaults, replaceAll]);
  /** Every field already empty (counters aside): Clear has nothing to do. */
  const isClear = useMemo(() => sameValues(fieldList, values, clearedValues(fieldList, values)), [fieldList, values]);
  /** The form holds the template's defaults: Reset has nothing to do. */
  const isDefault = useMemo(() => sameValues(fieldList, values, defaults), [fieldList, values, defaults]);
  const setCopies = useCallback((n: number) => setCopiesState(Math.min(MAX_COPIES, Math.max(1, Math.round(n)))), []);
  const setStep = useCallback((id: string, n: number) => setSteps((cur) => ({ ...cur, [id]: Math.round(n) })), []);

  // Live preview, debounced; the first one draws at once. Stale renders are dropped.
  const [preview, setPreview] = useState<QuickPrintPreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const seq = useRef(0);
  const hasPreview = preview !== null;
  const copyIndex = perCopy && previewCopy === 'last' ? copies - 1 : 0;
  useEffect(() => {
    const n = ++seq.current;
    if (previewScale < 1) return; // the preview box isn't measured yet
    const run = () => {
      renderLabel(effective, values, { scale: previewScale, copyIndex, copies, media })
        .then((r) => {
          if (n !== seq.current) return;
          setPreview({ canvas: r.canvas, warnings: overflowWarnings(r.overflow, r.layout, effective, values), problems: drawProblems(r.issues), stick: stickBands(r), heightDots: r.bitmap.height });
          setPreviewError(null);
        })
        .catch((e: unknown) => {
          if (n !== seq.current) return;
          setPreviewError(e instanceof Error ? e.message : String(e));
        });
    };
    const t = window.setTimeout(run, hasPreview ? PREVIEW_DEBOUNCE_MS : 0);
    return () => window.clearTimeout(t);
    // hasPreview only picks the delay; it is left out so it doesn't trigger a render of its own.
  }, [effective, values, previewScale, copyIndex, copies, media]);

  const warnedFields = useMemo(() => {
    const m = new Map<string, string>();
    for (const w of preview?.warnings ?? []) for (const id of w.fieldIds) if (!m.has(id)) m.set(id, "Doesn't fit on the label");
    return m;
  }, [preview]);

  // Printing.
  const [handle, setHandle] = useState<PrintHandle | null>(null);
  const [busy, setBusy] = useState(false);
  const lastJob = useRef<Job | null>(null);

  const finish = useCallback(
    (job: Job) => {
      const next = recordPrinted({
        labelId: templateId,
        name: template.name,
        template: effective,
        values: job.values,
        count: job.count,
        stock: media && stock ? { ...stock, media } : undefined,
      });
      const moved = counters.length > 0;
      if (moved) setValues((cur) => ({ ...cur, ...Object.fromEntries(counters.map((c) => [c.id, next[c.id] ?? cur[c.id] ?? 1])) }));
      const nextLabel = moved && counters[0] ? counterRange(effective, next, counters[0].id, 1) : undefined;
      toast.success(`Printed ${labelCount(job.count)}`, nextLabel ? { description: `Next starts at ${nextLabel}` } : undefined);
    },
    [effective, templateId, counters, template.name, media, stock],
  );

  const send = useCallback(
    (job: Job) => {
      lastJob.current = job;
      const h = printer.print(job.bitmaps, { media: dims.info, copies: job.copies });
      setHandle(h);
      void h.done.then((status) => {
        if (status === 'done') finish(job);
      });
    },
    [printer, finish, dims.info],
  );

  const print = useCallback(async () => {
    if (reason || busy) return;
    setBusy(true);
    try {
      const snapshot: FieldValues = { ...values };
      const rendered = await renderJob(effective, snapshot, copies, media);
      if (dryRun) {
        toast(`Dry run: ${labelCount(rendered.count)} rendered`, {
          description: `${rendered.bitmaps.length} bitmap${rendered.bitmaps.length === 1 ? '' : 's'} of ${dims.width} × ${dims.height} dots`,
        });
        return;
      }
      send({ ...rendered, values: snapshot });
    } catch (e) {
      toast.error("Couldn't draw the label", { description: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  }, [reason, busy, values, effective, copies, media, dryRun, dims.width, dims.height, send]);

  const retry = useCallback(() => {
    if (lastJob.current) send(lastJob.current);
  }, [send]);

  const fields: readonly Field[] = effective.fields ?? [];
  return {
    template: effective,
    fields,
    dims,
    values,
    setValue,
    applyValues,
    clearAll,
    resetToDefaults,
    isClear,
    isDefault,
    /** Required fields left empty by Clear: no error shown on them until edited (Print still explains). */
    quietFields: quiet as ReadonlySet<string>,
    copies,
    setCopies,
    steps,
    setStep,
    ranges,
    perCopy,
    previewCopy,
    setPreviewCopy,
    preview,
    previewError,
    warnedFields,
    invalidReason: reason,
    busy,
    print,
    /** A known printer that isn't answering: the job waits and retries, so say so calmly (not an error). */
    printerOffline: !dryRun && printer.state === 'offline',
    handle,
    retry,
    closeProgress: () => setHandle(null),
  };
}

export type QuickPrintState = ReturnType<typeof useQuickPrint>;
