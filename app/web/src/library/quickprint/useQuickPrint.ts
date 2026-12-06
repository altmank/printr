/**
 * Quick print state: form values, copies, counter steps, the debounced live preview and the print run.
 * Pure rules live in `./logic.ts`; this hook wires them to the store, the renderer and the printer.
 */
import type { Bitmap1, Field, FieldValue, FieldValues, MediaSpec, Template } from '@p1l/core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { labelStore } from '@/library/store';
import { usePrinter, type PrintHandle } from '@/printer';
import { labelDims, renderLabel } from '@/render';
import { stickBands, toast, type StickBand } from '@/ui';
import {
  MAX_COPIES, advanceCounters, counterRange, initialValues, invalidReason, labelCount, needsPerCopy, overflowWarnings,
  drawProblems, usedCounters, withSteps, type OverflowWarning,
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
}

export type PreviewCopy = 'first' | 'last';

interface Job {
  readonly bitmaps: readonly Bitmap1[];
  readonly copies: number;
  readonly count: number;
  readonly values: FieldValues;
}

/** One bitmap per copy when copies differ (counters, `{copy}`), else one bitmap printed `copies` times. */
async function renderJob(template: Template, values: FieldValues, copies: number, media: MediaSpec | undefined): Promise<Omit<Job, 'values'>> {
  if (!needsPerCopy(template) || copies === 1) {
    const r = await renderLabel(template, values, { mode: 'print', copyIndex: 0, copies, media });
    return { bitmaps: [r.bitmap], copies, count: copies };
  }
  const bitmaps: Bitmap1[] = [];
  for (let i = 0; i < copies; i++) {
    const r = await renderLabel(template, values, { mode: 'print', copyIndex: i, copies, media });
    bitmaps.push(r.bitmap);
  }
  return { bitmaps, copies: 1, count: copies };
}

export function useQuickPrint({ template, templateId, dryRun, previewScale, media }: UseQuickPrintOptions) {
  const printer = usePrinter();
  const [source, setSource] = useState({ template, templateId });
  const [values, setValues] = useState<Record<string, FieldValue>>(() =>
    initialValues(template.fields, templateId ? labelStore.lastValues(templateId) : undefined, new Date()),
  );
  const [copies, setCopiesState] = useState(1);
  const [steps, setSteps] = useState<Record<string, number>>({});
  const [previewCopy, setPreviewCopy] = useState<PreviewCopy>('first');

  // A different template (or id): start over with its own values.
  if (source.template !== template || source.templateId !== templateId) {
    setSource({ template, templateId });
    setValues(initialValues(template.fields, templateId ? labelStore.lastValues(templateId) : undefined, new Date()));
    setSteps({});
    setCopiesState(1);
    setPreviewCopy('first');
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

  const setValue = useCallback((id: string, v: FieldValue) => setValues((cur) => ({ ...cur, [id]: v })), []);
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
      const next = advanceCounters(effective, job.values, job.count);
      if (templateId) void labelStore.recordPrint(templateId, next);
      const moved = counters.length > 0;
      if (moved) setValues((cur) => ({ ...cur, ...Object.fromEntries(counters.map((c) => [c.id, next[c.id] ?? cur[c.id] ?? 1])) }));
      const nextLabel = moved && counters[0] ? counterRange(effective, next, counters[0].id, 1) : undefined;
      toast.success(`Printed ${labelCount(job.count)}`, nextLabel ? { description: `Next starts at ${nextLabel}` } : undefined);
    },
    [effective, templateId, counters],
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
