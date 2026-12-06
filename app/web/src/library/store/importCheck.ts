/**
 * Sorting an import into what can land and what can't, before it reaches the store. Pure: the template check is
 * passed in (core `parseTemplate` with the library's lookups in the app, a stub in tests).
 */
import type { Issue } from '@p1l/core';

export interface ImportSkip {
  /** File name, plus the label name when one file holds several. */
  readonly what: string;
  readonly reason: string;
}

export interface SortedImport {
  /** Items for `labelStore.importLabels({ labels })`: saved labels or `{ template }`. */
  readonly items: readonly unknown[];
  readonly skipped: readonly ImportSkip[];
}

export type TemplateCheck = (template: unknown) => readonly Issue[];

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/** The label-like entries of a parsed file: a label export, one saved label, or one bare template. */
function entries(data: unknown): unknown[] | undefined {
  if (!isObj(data)) return undefined;
  if (Array.isArray(data.labels)) return data.labels;
  if (isObj(data.template)) return [data];
  if (data.schema === 'p1l-template/1') return [{ template: data }];
  return undefined;
}

export function sortImport(file: string, text: string, check: TemplateCheck): SortedImport {
  let data: unknown;
  try {
    data = JSON.parse(text) as unknown;
  } catch {
    return { items: [], skipped: [{ what: file, reason: 'Not a JSON file' }] };
  }
  const list = entries(data);
  if (!list) return { items: [], skipped: [{ what: file, reason: 'Not a PrintR label or label export' }] };
  if (list.length === 0) return { items: [], skipped: [{ what: file, reason: 'The file has no labels' }] };
  const items: unknown[] = [];
  const skipped: ImportSkip[] = [];
  for (const item of list) {
    const t = isObj(item) ? item.template : undefined;
    const name = isObj(t) && typeof t.name === 'string' && t.name ? t.name : undefined;
    const what = list.length > 1 && name ? `${file}: ${name}` : file;
    const errors = t === undefined ? [] : check(t).filter((i) => i.severity !== 'warning');
    if (t === undefined) skipped.push({ what, reason: 'Entry has no template' });
    else if (errors[0]) skipped.push({ what, reason: errors[0].path ? `${errors[0].path}: ${errors[0].message}` : errors[0].message });
    else items.push(item);
  }
  return { items, skipped };
}
