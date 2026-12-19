/**
 * A print job's rendering and its bookkeeping, shared by Quick print and the one-tap print sheet (presets, history).
 */
import type { Bitmap1, FieldValues, MediaSpec, Template } from '@p1l/core';
import { labelStore, printHistory, type HistoryStock } from '@/library/store';
import { renderLabel } from '@/render';
import { advanceCounters, needsPerCopy } from './logic';

export interface RenderedJob {
  readonly bitmaps: readonly Bitmap1[];
  /** Times the printer repeats the bitmaps (1 when each copy has its own bitmap). */
  readonly copies: number;
  /** Labels that come out. */
  readonly count: number;
}

/** One bitmap per copy when copies differ (counters, `{copy}`), else one bitmap printed `copies` times. */
export async function renderJob(template: Template, values: FieldValues, copies: number, media: MediaSpec | undefined): Promise<RenderedJob> {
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

export interface PrintedJob {
  /** Library id it was printed from (bundled or saved); remembered as its last values when it still exists. */
  readonly labelId?: string | undefined;
  readonly name: string;
  /** The template as printed. */
  readonly template: Template;
  /** Values as printed (counters at their first value). */
  readonly values: FieldValues;
  /** Labels printed. */
  readonly count: number;
  readonly stock?: HistoryStock | undefined;
}

/**
 * After a successful print: remember the values (counters moved past the printed ones) for the label and add the
 * print to History. Returns the values the next print starts from.
 */
export function recordPrinted(job: PrintedJob): FieldValues {
  const next = advanceCounters(job.template, job.values, job.count);
  if (job.labelId && labelStore.resolveTemplate(job.labelId)) void labelStore.recordPrint(job.labelId, next);
  void printHistory.record({
    ...(job.labelId ? { labelId: job.labelId } : {}),
    name: job.name,
    template: job.template,
    values: job.values,
    copies: job.count,
    ...(job.stock ? { stock: job.stock } : {}),
  });
  return next;
}
