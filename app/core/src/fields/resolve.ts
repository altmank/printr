/**
 * Field resolution: template fields + user values + built-ins → a context that interpolates placeholders.
 */
import { parseVisibleIf, testTerm, type VisibleTerm } from './visible.ts';
import type { Field, FieldValue, FieldValues } from '../schema/fields.ts';
import { addToDate, formatDate, looksLikeDateFormat, parseDate } from './dates.ts';
import { parsePlaceholders, type Formatter, type Segment } from './placeholders.ts';
import { evalExpr, formatExprNumber, parseExpr, toExprNumber } from './expr.ts';

/** A resolved value as formatters see it. Dates carry whether they include a time. */
export type Value = string | number | boolean | { readonly date: Date; readonly time: boolean } | undefined;

export interface ResolveOptions {
  /** The clock for `today`/`now` (default: new Date()). Pass a fixed date in tests and thumbnails. */
  now?: Date;
  /** 0-based copy index within a print run (counters advance by `step` per copy). Default 0. */
  copyIndex?: number;
  /** Total copies in the run (for `{copies}`). Default 1. */
  copies?: number;
}

export interface FieldIssue {
  readonly field: string;
  readonly message: string;
}

/** The result of resolving fields: interpolate strings with it. Immutable. */
export interface ResolvedFields {
  /** Final value per field id (and built-in). */
  readonly values: Readonly<Record<string, Value>>;
  /** Required fields with an empty value. */
  readonly missing: readonly string[];
  /**
   * Fill `{placeholders}` in a string. Unknown names stay literal (e.g. `{typo}`) so mistakes show; so does an `{=…}`
   * with a syntax error or an unknown id. An `{=…}` whose fields are empty or not numbers, or that divides by zero,
   * is empty (formatters such as `or:` then see an empty value).
   */
  interpolate(text: string): string;
  /** Whether a `visibleIf` expression (`field` or `!field`) is true. */
  isVisible(expr: string | undefined): boolean;
  /** Formatter problems seen so far (unknown formatter, bad argument, bad date). */
  readonly issues: readonly FieldIssue[];
}

export const BUILTIN_NAMES = ['today', 'now', 'time', 'copy', 'copies'] as const;

const DEFAULT_DATE_FORMAT = 'D MMM YYYY';
const DEFAULT_DATETIME_FORMAT = 'D MMM YYYY HH:mm';

/**
 * Resolve values for `fields` (template fields or component params). A value that is absent (`undefined`) falls back to
 * `default`; an explicit `''` stays empty for every type (a required field then lands in `missing`).
 * Counters are the exception: `''` restarts them at `start`.
 * `parent`, when given, is used to interpolate string values first (component params may hold `{templateField}`).
 */
export function resolveFields(
  fields: readonly Field[] | undefined,
  input: FieldValues = {},
  options: ResolveOptions = {},
  parent?: ResolvedFields,
): ResolvedFields {
  const now = options.now ?? new Date();
  const copyIndex = options.copyIndex ?? 0;
  const values: Record<string, Value> = {
    today: { date: new Date(now.getFullYear(), now.getMonth(), now.getDate()), time: false },
    now: { date: new Date(now.getTime()), time: true },
    time: formatDate(now, 'HH:mm'),
    copy: copyIndex + 1,
    copies: options.copies ?? 1,
  };
  const formats: Record<string, string> = {};
  const missing: string[] = [];
  const issues: FieldIssue[] = [];

  for (const f of fields ?? []) {
    let raw: FieldValue | undefined = input[f.id];
    if (typeof raw === 'string' && parent) raw = parent.interpolate(raw);
    let v: Value;
    switch (f.type) {
      case 'text':
      case 'multiline':
        v = raw === undefined ? (f.default ?? '') : String(raw);
        break;
      case 'choice':
        v = raw === undefined ? (f.default ?? '') : String(raw);
        break;
      case 'number': {
        const n = raw === undefined ? f.default : raw === '' ? undefined : Number(raw);
        v = n === undefined || Number.isNaN(n) ? '' : n;
        break;
      }
      case 'boolean':
        v = raw === undefined ? (f.default ?? false) : toBoolean(raw);
        break;
      case 'date': {
        const s = raw === undefined ? f.default : String(raw);
        if (s === undefined || s === '') v = '';
        else {
          const d = parseDate(s, now);
          if (!d) issues.push({ field: f.id, message: `"${s}" is not a date (use YYYY-MM-DD or today)` });
          v = d ? { date: d, time: false } : '';
        }
        if (f.format) formats[f.id] = f.format;
        break;
      }
      case 'counter': {
        const start = raw === undefined || raw === '' ? (f.default ?? f.start ?? 1) : Number(raw);
        const n = start + copyIndex * (f.step ?? 1);
        v = f.pad ? padNumber(n, f.pad) : n;
        if (f.prefix || f.suffix) v = `${f.prefix ?? ''}${v}${f.suffix ?? ''}`;
        break;
      }
    }
    values[f.id] = v;
    if (f.required && isEmpty(v)) missing.push(f.id);
  }

  /** An `{=…}` placeholder: evaluate, then run its formatters on the number (or on '' when there is none). */
  const computed = (seg: Segment & { kind: 'expr' }): string => {
    const parsed = parseExpr(seg.expr);
    if (!parsed.ok) { issues.push({ field: seg.raw, message: `${seg.raw}: ${parsed.error}` }); return seg.raw; }
    const lookup = (name: string): Value | null =>
      name in values ? values[name] : parent && name in parent.values ? parent.values[name] : null;
    if (parsed.refs.some((name) => lookup(name) === null)) return seg.raw;
    const n = evalExpr(parsed.expr, (name) => toExprNumber(lookup(name) ?? undefined));
    let v: Value = n ?? '';
    for (const fm of seg.formatters) {
      // Number-aware formatters see the exact result; the rest see its default text (at most 2 decimals).
      if (typeof v === 'number' && !NUMERIC_FORMATTERS.has(fm.name)) v = formatExprNumber(v);
      const f = fm.arg?.includes('{') ? { ...fm, arg: resolved.interpolate(fm.arg) } : fm;
      v = applyFormatter(v, f, now, (m) => issues.push({ field: seg.raw, message: m }));
    }
    return typeof v === 'number' ? formatExprNumber(v) : toText(v);
  };

  const resolved: ResolvedFields = {
    values,
    missing,
    issues,
    interpolate(text: string): string {
      if (!text.includes('{') && !text.includes('}')) return text;
      let out = '';
      for (const seg of parsePlaceholders(text)) {
        if (seg.kind === 'text') { out += seg.text; continue; }
        if (seg.kind === 'expr') { out += computed(seg); continue; }
        if (!(seg.name in values)) {
          if (parent && seg.name in parent.values) { out += parent.interpolate(seg.raw); continue; }
          out += seg.raw;
          continue;
        }
        let v = values[seg.name];
        for (const fm of seg.formatters) {
          const f = fm.arg?.includes('{') ? { ...fm, arg: resolved.interpolate(fm.arg) } : fm;
          v = applyFormatter(v, f, now, (m) => issues.push({ field: seg.name, message: m }));
        }
        out += toText(v, formats[seg.name]);
      }
      return out;
    },
    isVisible(expr: string | undefined): boolean {
      if (!expr) return true;
      const groups = parseVisibleIf(expr);
      if (!groups) return true;
      const test = (t: VisibleTerm) => {
        const v = t.name in values ? values[t.name] : parent?.values[t.name];
        return testTerm(t, typeof v === 'boolean' ? String(v) : toText(v), isEmpty(v));
      };
      return groups.some((g) => g.every(test));
    },
  };
  return resolved;
}

/** Empty = undefined, '', false, 0 is NOT empty (a count of 0 is a value). */
export function isEmpty(v: Value): boolean {
  return v === undefined || v === '' || v === false;
}

/** Booleans from forms, URLs and component params: a template boolean passed down as `{flag}` arrives as "Yes" or "". */
function toBoolean(raw: FieldValue): boolean {
  if (typeof raw === 'string') return !['', 'false', '0', 'no', 'off'].includes(raw.trim().toLowerCase());
  return raw === true || (typeof raw === 'number' && raw !== 0);
}

function padNumber(n: number, width: number, ch = '0'): string {
  const neg = n < 0;
  const s = String(Math.abs(n)).padStart(width, ch);
  return neg ? `-${s}` : s;
}

function toText(v: Value, dateFormat?: string): string {
  if (v === undefined || v === false) return '';
  if (v === true) return 'Yes';
  if (typeof v === 'object') return formatDate(v.date, dateFormat ?? (v.time ? DEFAULT_DATETIME_FORMAT : DEFAULT_DATE_FORMAT));
  return String(v);
}

function toNumber(v: Value): number {
  if (typeof v === 'number') return v;
  if (typeof v === 'string') return Number(v.replace(/[,\s]/g, ''));
  return Number.NaN;
}

function asDate(v: Value, now: Date): { date: Date; time: boolean } | null {
  if (v && typeof v === 'object') return v;
  if (typeof v === 'string') {
    const d = parseDate(v, now);
    return d ? { date: d, time: v === 'now' || v.includes('T') } : null;
  }
  return null;
}

/** Formatters that read a computed `{=…}` result as an exact number. */
const NUMERIC_FORMATTERS: ReadonlySet<string> = new Set(['fixed', 'money', 'pct', 'if']);

export const FORMATTERS = [
  'upper', 'lower', 'title', 'trim', 'pad', 'fixed', 'money', 'pct', 'date', 'add', 'or', 'pre', 'suf', 'if', 'truncate',
  'map', 'plural',
] as const;

/**
 * `map:key=text;key2=text2;*=fallback` → the text for the value's key (exact match first, then ignoring case;
 * an empty key matches an empty value). No match and no `*` leaves the value as is. `undefined` = bad syntax.
 */
export function parseMap(arg: string): Map<string, string> | undefined {
  const out = new Map<string, string>();
  for (const part of arg.split(';')) {
    if (!part.trim()) continue;
    const k = part.indexOf('=');
    if (k < 0) return undefined;
    out.set(part.slice(0, k).trim(), part.slice(k + 1));
  }
  return out;
}

function mapValue(v: Value, arg: string, issue: (m: string) => void): Value {
  const table = parseMap(arg);
  if (!table) { issue('map needs key=text pairs separated by ";", e.g. map:a=Alpha;b=Beta;*=Other'); return v; }
  const key = isEmpty(v) ? '' : toText(v).trim();
  if (table.has(key)) return table.get(key)!;
  const lower = key.toLowerCase();
  for (const [k, t] of table) if (k !== '*' && k.toLowerCase() === lower) return t;
  return table.get('*') ?? v;
}

/** `plural:one:many` → `one` when the number is ±1, else `many`; `#` in either form becomes the number. */
function plural(v: Value, arg: string, issue: (m: string) => void): Value {
  if (isEmpty(v) || toText(v) === '') return v;
  const k = arg.indexOf(':');
  if (k < 0) { issue('plural needs two forms, e.g. plural:day:days or plural:# day:# days'); return v; }
  const n = Number(toText(v));
  if (!Number.isFinite(n)) { issue(`plural: "${toText(v)}" is not a number`); return v; }
  return (Math.abs(n) === 1 ? arg.slice(0, k) : arg.slice(k + 1)).replaceAll('#', toText(v));
}

function applyFormatter(v: Value, f: Formatter, now: Date, issue: (m: string) => void): Value {
  const arg = f.arg ?? '';
  switch (f.name) {
    case 'upper': return toText(v).toUpperCase();
    case 'lower': return toText(v).toLowerCase();
    case 'title': return toText(v).toLowerCase().replace(/(^|[\s\-/(])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase());
    case 'trim': return toText(v).trim();
    case 'pad': {
      const k = arg.indexOf(':');
      const width = Number(k < 0 ? arg : arg.slice(0, k));
      const ch = k < 0 ? '0' : (arg.slice(k + 1) || ' ');
      if (!Number.isInteger(width) || width < 1) { issue(`pad needs a width, e.g. pad:4`); return v; }
      if (isEmpty(v)) return v;
      const n = toNumber(v);
      return typeof v === 'number' || (ch === '0' && Number.isInteger(n) && toText(v).trim() !== '')
        ? padNumber(n, width, ch)
        : toText(v).padStart(width, ch);
    }
    case 'fixed': {
      const n = toNumber(v);
      const d = arg === '' ? 0 : Number(arg);
      if (isEmpty(v) || Number.isNaN(n)) return v;
      return n.toFixed(Math.max(0, Math.min(10, d)));
    }
    case 'money': {
      const n = toNumber(v);
      if (isEmpty(v) || Number.isNaN(n)) return v;
      const [int, frac] = Math.abs(n).toFixed(2).split('.');
      const grouped = int!.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
      return `${n < 0 ? '-' : ''}${arg}${grouped}.${frac}`;
    }
    case 'pct': {
      // Percent change from the reference (the argument) to the value: {now|pct:{was}} → "−30%". Optional decimals: pct:{was}:1.
      const k = arg.lastIndexOf(':');
      const ref = toNumber(k < 0 ? arg : arg.slice(0, k));
      const d = k < 0 ? 0 : Number(arg.slice(k + 1));
      const n = toNumber(v);
      if (isEmpty(v) || Number.isNaN(n) || toText(v).trim() === '') return '';
      if (Number.isNaN(ref) || ref === 0 || !Number.isInteger(d) || d < 0 || d > 4) {
        if (arg.trim() !== '') issue(`pct needs a non-zero reference number, e.g. pct:{was} or pct:{was}:1, got "${arg}"`);
        return '';
      }
      const change = ((n - ref) / ref) * 100;
      const text = Math.abs(change).toFixed(d);
      if (Number(text) === 0) return `${(0).toFixed(d)}%`;
      return `${change < 0 ? '−' : '+'}${text}%`;
    }
    case 'date': {
      if (isEmpty(v)) return v;
      const d = asDate(v, now);
      if (!d) { issue(`cannot format "${toText(v)}" as a date`); return v; }
      return formatDate(d.date, arg || DEFAULT_DATE_FORMAT);
    }
    case 'add': {
      if (isEmpty(v)) return v;
      const d = asDate(v, now);
      if (!d) { issue(`cannot add to "${toText(v)}": not a date`); return v; }
      const r = addToDate(d.date, arg);
      if (!r) { issue(`add needs an amount like 30d, 2w, 6m, 1y, got "${arg}"`); return v; }
      return { date: r, time: d.time };
    }
    case 'or': return isEmpty(v) || toText(v) === '' ? arg : v;
    case 'pre': return isEmpty(v) || toText(v) === '' ? '' : arg + toText(v);
    case 'suf': return isEmpty(v) || toText(v) === '' ? '' : toText(v) + arg;
    case 'if': {
      const k = arg.indexOf(':');
      const yes = k < 0 ? arg : arg.slice(0, k);
      const no = k < 0 ? '' : arg.slice(k + 1);
      return isEmpty(v) || v === 0 || v === 'false' ? no : yes;
    }
    case 'map': return mapValue(v, arg, issue);
    case 'plural': return plural(v, arg, issue);
    case 'truncate': {
      const n = Number(arg);
      const s = toText(v);
      if (!Number.isInteger(n) || n < 1) { issue('truncate needs a length, e.g. truncate:12'); return v; }
      return s.length > n ? `${s.slice(0, Math.max(1, n - 1)).trimEnd()}…` : s;
    }
    default: {
      // Bare date pattern: {expiry|DD MMM YYYY}
      const d = asDate(v, now);
      if (d && f.arg === undefined && looksLikeDateFormat(f.name)) return formatDate(d.date, f.name);
      issue(`unknown formatter "${f.name}"`);
      return v;
    }
  }
}
