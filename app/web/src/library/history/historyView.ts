/**
 * History screen logic, pure for tests: search, day groups, the row's text, and how a reprint opens.
 */
import type { FieldValues, Template } from '@p1l/core';
import type { HistoryEntry } from '@/library/store';
import { searchText, tellingValues, valuesForFields } from '@/library/quickprint/values';

const DAY = 86_400_000;

function startOfDay(t: number): number {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** "Today", "Yesterday", "Monday 30 Nov", or with the year when it isn't this one. */
export function dayTitle(t: number, now: number): string {
  const days = Math.round((startOfDay(now) - startOfDay(t)) / DAY);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  const d = new Date(t);
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  return d.toLocaleDateString(undefined, {
    weekday: days < 7 ? 'long' : 'short',
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

export interface DayGroup {
  readonly key: number;
  readonly title: string;
  readonly entries: readonly HistoryEntry[];
}

/** Consecutive entries (newest first) grouped by the local day they were printed. */
export function groupByDay(entries: readonly HistoryEntry[], now: number): DayGroup[] {
  const out: { key: number; title: string; entries: HistoryEntry[] }[] = [];
  for (const e of entries) {
    const key = startOfDay(e.printedAt);
    const last = out.at(-1);
    if (last?.key === key) last.entries.push(e);
    else out.push({ key, title: dayTitle(e.printedAt, now), entries: [e] });
  }
  return out;
}

/** Entries whose name or values hold every word of the query (any case). */
export function filterHistory(entries: readonly HistoryEntry[], query: string): readonly HistoryEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return entries;
  return entries.filter((e) => {
    const hay = `${e.name.toLowerCase()} ${searchText(e.template, e.values)}`;
    return words.every((w) => hay.includes(w));
  });
}

/** The row's second line: its 1–2 most telling values. */
export function rowValues(e: HistoryEntry): string {
  return tellingValues(e.template, e.values).join(' · ');
}

/** Same layout and fields (JSON equal), so a reprint can use the label itself (its presets, its last values). */
export function sameTemplate(a: Template, b: Template | undefined): boolean {
  return !!b && JSON.stringify({ ...a, id: '' }) === JSON.stringify({ ...b, id: '' });
}

/**
 * Where a history entry's values go as a preset: the label it came from, as it is now (values of fields it no longer
 * has are dropped). Undefined when the label is gone or the print had none (an agent's ad-hoc label).
 */
export function presetTarget(
  e: HistoryEntry,
  resolve: (id: string) => Template | undefined,
): { templateId: string; template: Template; values: FieldValues } | undefined {
  const template = e.labelId ? resolve(e.labelId) : undefined;
  if (!e.labelId || !template) return undefined;
  const values = sameTemplate(e.template, template) ? e.values : valuesForFields(template.fields, e.values);
  return { templateId: e.labelId, template, values };
}
