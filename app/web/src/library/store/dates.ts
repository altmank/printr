import type { Field, FieldValues } from '@p1l/core';

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Local date as `YYYY-MM-DD`. */
export function isoDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function parseIso(s: string): Date | undefined {
  const m = ISO.exec(s);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : undefined;
}

const DAY = 86_400_000;

/**
 * Last-used values for quick print, with dates rolled forward: the first date field moves to today and every other
 * date keeps its offset from it (opened 1 Dec / best by 8 Dec → opened today / best by today + 7).
 * Dates are never rolled backwards, and values for fields that no longer exist are dropped.
 */
export function rollValues(fields: readonly Field[] | undefined, last: FieldValues | undefined, now = new Date()): FieldValues {
  if (!last || !fields) return {};
  const out: Record<string, string | number | boolean> = {};
  const dateFields = fields.filter((f) => f.type === 'date');
  const anchor = dateFields.map((f) => last[f.id]).find((v): v is string => typeof v === 'string' && ISO.test(v));
  const anchorDate = anchor ? parseIso(anchor) : undefined;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const shift = anchorDate ? Math.max(0, Math.round((today.getTime() - anchorDate.getTime()) / DAY)) : 0;
  for (const f of fields) {
    const v = last[f.id];
    if (v === undefined) continue;
    if (f.type === 'date' && typeof v === 'string') {
      const d = parseIso(v);
      out[f.id] = d ? isoDate(new Date(d.getFullYear(), d.getMonth(), d.getDate() + shift)) : v;
    } else {
      out[f.id] = v;
    }
  }
  return out;
}
