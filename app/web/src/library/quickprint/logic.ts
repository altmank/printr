/**
 * Quick print logic without React or the DOM: initial values, field grouping, counter ranges, per-copy detection,
 * overflow messages and button text. Unit-tested in `logic.test.ts`.
 */
import {
  addToDate, placeholderNames, resolveFields,
  type Element, type Field, type FieldValue, type FieldValues, type LayoutResult, type Template,
} from '@p1l/core';
import { isoDate } from '@/library/store/dates';

export type CounterField = Extract<Field, { type: 'counter' }>;

/** Most copies one run renders (each copy may be its own bitmap). */
export const MAX_COPIES = 200;

/**
 * The template's own starting value for a field, or undefined when it has none (core then applies its default).
 * Dates resolve `today` to an ISO date; counters start at `start`.
 */
export function defaultValue(field: Field, now: Date): FieldValue | undefined {
  if (field.type === 'date') return field.default === 'today' ? isoDate(now) : field.default;
  if (field.type === 'counter') return field.default ?? field.start ?? 1;
  return field.default;
}

/**
 * Starting values: the last printed value when it still fits the field's type, else the template default. A field
 * with neither is left out (undefined = "use default" in core); "" is only ever sent when the user cleared a field.
 */
export function initialValues(fields: readonly Field[] | undefined, last: FieldValues | undefined, now: Date): Record<string, FieldValue> {
  const out: Record<string, FieldValue> = {};
  for (const f of fields ?? []) {
    const prev = last?.[f.id];
    const def = defaultValue(f, now);
    const fitsType = prev !== undefined && (def === undefined ? typeof prev === expectedType(f) : typeof prev === typeof def);
    const v = fitsType ? prev : def;
    if (v !== undefined) out[f.id] = v;
  }
  return out;
}

/**
 * Quick print "Clear": every field emptied so the user can type fresh values. Text, numbers, dates and choices become
 * "" (prints nothing, not the default), switches turn off. Counters keep their current value: a serial can't be blank
 * and restarting it would print numbers twice.
 */
export function clearedValues(fields: readonly Field[] | undefined, current: FieldValues): Record<string, FieldValue> {
  const out: Record<string, FieldValue> = {};
  for (const f of fields ?? []) {
    if (f.type === 'counter') {
      const v = current[f.id];
      if (v !== undefined) out[f.id] = v;
    } else out[f.id] = f.type === 'boolean' ? false : '';
  }
  return out;
}

/**
 * Quick print "Reset": the template's own defaults, ignoring the last printed values. Counters keep their current
 * value (see `clearedValues`).
 */
export function defaultValues(fields: readonly Field[] | undefined, current: FieldValues, now: Date): Record<string, FieldValue> {
  const out = initialValues(fields, undefined, now);
  for (const f of fields ?? []) {
    if (f.type !== 'counter') continue;
    const v = current[f.id];
    if (v !== undefined) out[f.id] = v;
  }
  return out;
}

/** The two value sets agree on every field of the form (a missing value equals a missing value only). */
export function sameValues(fields: readonly Field[] | undefined, a: FieldValues, b: FieldValues): boolean {
  return (fields ?? []).every((f) => a[f.id] === b[f.id]);
}

/** Required fields that are empty in `values`: the ones a Clear left blank. */
export function emptyRequired(fields: readonly Field[] | undefined, values: FieldValues): Set<string> {
  return new Set(
    (fields ?? []).filter((f) => f.required && f.type !== 'counter' && (values[f.id] === undefined || values[f.id] === '' || values[f.id] === false)).map((f) => f.id),
  );
}

function expectedType(f: Field): 'string' | 'number' | 'boolean' {
  if (f.type === 'number' || f.type === 'counter') return 'number';
  if (f.type === 'boolean') return 'boolean';
  return 'string';
}

export interface FieldGroup {
  /** Heading, or undefined for ungrouped fields. */
  readonly name: string | undefined;
  readonly fields: readonly Field[];
}

/** Fields sorted by `order` (ties keep declaration order), then grouped by `group` in order of first appearance. */
export function groupFields(fields: readonly Field[] | undefined): FieldGroup[] {
  const sorted = (fields ?? [])
    .map((f, i) => ({ f, i }))
    .sort((a, b) => (a.f.order ?? 0) - (b.f.order ?? 0) || a.i - b.i)
    .map((x) => x.f);
  const groups: { name: string | undefined; fields: Field[] }[] = [];
  for (const f of sorted) {
    const name = f.group?.trim() || undefined;
    const g = groups.find((x) => x.name === name);
    if (g) g.fields.push(f);
    else groups.push({ name, fields: [f] });
  }
  return groups;
}

/** Strings in an element tree that may hold placeholders (text, QR/barcode data, component params). */
export function elementStrings(elements: readonly Element[]): string[] {
  const out: string[] = [];
  const walk = (els: readonly Element[]) => {
    for (const el of els) {
      if (el.type === 'text') out.push(el.text);
      else if (el.type === 'qr' || el.type === 'barcode') out.push(el.data);
      else if (el.type === 'component') {
        for (const v of Object.values(el.params ?? {})) if (typeof v === 'string') out.push(v);
      } else if (el.type === 'group') walk(el.children);
    }
  };
  walk(elements);
  return out;
}

/** Placeholder names used anywhere on the label. */
export function usedNames(template: Template): Set<string> {
  return new Set(elementStrings(template.elements).flatMap((s) => placeholderNames(s)));
}

/** Counter fields the label actually prints. */
export function usedCounters(template: Template): CounterField[] {
  const used = usedNames(template);
  return (template.fields ?? []).filter((f): f is CounterField => f.type === 'counter' && used.has(f.id));
}

/** True when copies differ (a counter or `{copy}` is printed), so each copy needs its own bitmap. */
export function needsPerCopy(template: Template): boolean {
  const used = usedNames(template);
  return used.has('copy') || (template.fields ?? []).some((f) => f.type === 'counter' && used.has(f.id));
}

/** The template with counter steps replaced by the form's values (core reads `step` from the field). */
export function withSteps(template: Template, steps: Readonly<Record<string, number>>): Template {
  if (!template.fields?.some((f) => f.type === 'counter' && steps[f.id] !== undefined)) return template;
  return {
    ...template,
    fields: template.fields.map((f) => (f.type === 'counter' && steps[f.id] !== undefined ? { ...f, step: steps[f.id] } : f)),
  };
}

const RANGE_MAX = 28;

function shorten(s: string): string {
  const one = s.replace(/\s+/g, ' ').trim();
  return one.length > RANGE_MAX ? `${one.slice(0, RANGE_MAX - 1)}…` : one;
}

/**
 * What the first and last copy print for a counter, e.g. "L-001 → L-010": the line of label text that uses the
 * counter, interpolated for copy 0 and copy N-1. Falls back to the formatted counter alone.
 */
export function counterRange(template: Template, values: FieldValues, counterId: string, copies: number, now = new Date()): string {
  const source = elementStrings(template.elements)
    .flatMap((s) => s.split('\n'))
    .find((line) => placeholderNames(line).includes(counterId));
  const at = (copyIndex: number) => {
    const r = resolveFields(template.fields, values, { now, copyIndex, copies });
    return shorten(source ? r.interpolate(source) : String(r.values[counterId] ?? ''));
  };
  const first = at(0);
  return copies > 1 ? `${first} → ${at(copies - 1)}` : first;
}

/** Values to remember after a run: counters continue where the run stopped. */
export function advanceCounters(template: Template, values: FieldValues, copies: number): Record<string, FieldValue> {
  const out: Record<string, FieldValue> = {};
  for (const [k, v] of Object.entries(values)) if (v !== undefined) out[k] = v;
  for (const f of usedCounters(template)) {
    const start = Number(values[f.id] ?? f.default ?? f.start ?? 1);
    out[f.id] = start + copies * (f.step ?? 1);
  }
  return out;
}

/** Required fields that are empty (core's rule: '' / false / missing are empty, 0 is a value). */
export function missingFields(template: Template, values: FieldValues): Field[] {
  const missing = new Set(resolveFields(template.fields, values).missing);
  return (template.fields ?? []).filter((f) => missing.has(f.id));
}

/** Why printing is not possible right now, or undefined when it is. */
export function invalidReason(template: Template, values: FieldValues): string | undefined {
  const missing = missingFields(template, values);
  if (missing.length === 0) return undefined;
  const names = missing.map((f) => f.label);
  return missing.length === 1 ? `Fill in ${names[0]} first` : `Fill in ${names.slice(0, -1).join(', ')} and ${names.at(-1)} first`;
}

export function labelCount(n: number): string {
  return `${n} label${n === 1 ? '' : 's'}`;
}

export function printButtonText(copies: number, dryRun: boolean): string {
  return `${dryRun ? 'Render' : 'Print'} ${labelCount(copies)}`;
}

export interface OverflowWarning {
  /** Laid-out element id. */
  readonly elementId: string;
  /** Fields whose placeholders feed the element's text. */
  readonly fieldIds: readonly string[];
  /** Sentence for the warning, e.g. “Basmati rice” doesn't fit — shorten it or the text will be cut. */
  readonly message: string;
}

const QUOTE_MAX = 40;

/**
 * Turn the renderer's overflow list (element ids, or element paths from core issues) into messages and the fields to
 * mark, by reading `{field}` placeholders in the overflowing element's text.
 */
export function overflowWarnings(
  overflow: readonly string[],
  layout: Pick<LayoutResult, 'elements'>,
  template: Template,
  values: FieldValues,
): OverflowWarning[] {
  const fieldIds = new Set((template.fields ?? []).map((f) => f.id));
  const resolved = resolveFields(template.fields, values);
  const seen = new Set<string>();
  const out: OverflowWarning[] = [];
  for (const key of overflow) {
    const le = layout.elements.find((e) => e.id === key || e.path === key);
    const id = le?.id ?? key;
    if (seen.has(id)) continue;
    seen.add(id);
    const text = le?.element.type === 'text' ? le.element.text : undefined;
    const fields = text ? placeholderNames(text).filter((n) => fieldIds.has(n)) : [];
    const shown = text ? resolved.interpolate(text).replace(/\s+/g, ' ').trim() : '';
    const quote = shown.length > QUOTE_MAX ? `${shown.slice(0, QUOTE_MAX - 1)}…` : shown;
    out.push({
      elementId: id,
      fieldIds: fields,
      message: quote ? `“${quote}” doesn't fit. Shorten it or the text will be cut.` : `Some text doesn't fit. Shorten it or it will be cut.`,
    });
  }
  return out;
}

export interface DatePreset {
  readonly label: string;
  /** `addToDate` spec from today; '' = today. */
  readonly spec: string;
}

export const DATE_PRESETS: readonly DatePreset[] = [
  { label: 'Today', spec: '' },
  { label: '+7 d', spec: '7d' },
  { label: '+1 mo', spec: '1m' },
  { label: '+1 yr', spec: '1y' },
];

/** ISO date for a preset, counted from `now`. */
export function presetDate(preset: DatePreset, now: Date): string {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return isoDate(preset.spec ? (addToDate(today, preset.spec) ?? today) : today);
}

/** Decimal places implied by a number field's step (0.25 → 2). */
export function stepPrecision(step: number | undefined): number {
  if (step === undefined || Number.isInteger(step)) return 0;
  const s = String(step);
  const dot = s.indexOf('.');
  return dot < 0 ? 0 : Math.min(6, s.length - dot - 1);
}

/** Joins hint fragments as sentences: a period is added where one is missing, empty parts are dropped.
 *  The last part keeps its own ending ("Prints L-001 → L-010" reads fine without a period). */
export function joinSentences(parts: readonly (string | undefined)[]): string {
  const kept = parts.map((p) => p?.trim()).filter((p): p is string => !!p);
  return kept.map((p, i) => (i < kept.length - 1 && !/[.!?…:]$/.test(p) ? `${p}.` : p)).join(' ');
}

/** Soft-limit hint for text: "12 / 30", or a warning past the limit. */
export function lengthNote(value: string, maxLength: number | undefined): { text: string; over: boolean } | undefined {
  if (!maxLength) return undefined;
  const n = [...value].length;
  if (n > maxLength) return { text: `${n} / ${maxLength} characters. It may not fit.`, over: true };
  return n >= maxLength * 0.75 ? { text: `${n} / ${maxLength}`, over: false } : undefined;
}

/** Soft-limit hint for multiline text. */
export function linesNote(value: string, maxLines: number | undefined): { text: string; over: boolean } | undefined {
  if (!maxLines) return undefined;
  const n = value === '' ? 0 : value.split('\n').length;
  if (n > maxLines) return { text: `${n} lines, the label fits ${maxLines}. Extra lines may be cut.`, over: true };
  return { text: `Up to ${maxLines} line${maxLines === 1 ? '' : 's'}`, over: false };
}

/** Issue messages worth showing under the preview. Overflow is left out: the fields themselves say "Doesn't fit". */
export function drawProblems(issues: readonly { message: string }[]): string[] {
  return [...new Set(issues.map((i) => i.message).filter((m) => !/overflows/.test(m)))];
}
