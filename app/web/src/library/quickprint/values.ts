/**
 * Value sets in a few words: the 1–2 values that tell prints apart (history rows, the print sheet, preset names).
 * Pure, for tests.
 */
import type { Field, FieldValues, Template } from '@p1l/core';
import { PRESET_NAME_MAX } from '@/library/store/presets';

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Words first: free text and choices tell a print apart better than numbers, serials and dates. */
const RANK: Record<Field['type'], number> = { text: 0, multiline: 0, choice: 0, number: 1, counter: 2, date: 3, boolean: 9 };

function shortDate(v: string): string {
  const m = ISO.exec(v);
  if (!m) return v;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

/** One field's value as a short display string ('' = nothing worth showing). */
export function displayValue(f: Field, v: FieldValues[string] | undefined): string {
  if (v === undefined || v === '' || typeof v === 'boolean') return '';
  switch (f.type) {
    case 'multiline':
      return String(v).split('\n').map((l) => l.trim()).filter(Boolean).join(' · ');
    case 'choice': {
      const opt = f.options.find((o) => (typeof o === 'string' ? o : o.value) === v);
      return opt && typeof opt !== 'string' && opt.label ? opt.label : String(v);
    }
    case 'number':
      return f.unit ? `${v} ${f.unit}` : String(v);
    case 'counter': {
      const n = typeof v === 'number' && f.pad ? String(v).padStart(f.pad, '0') : String(v);
      return `${f.prefix ?? ''}${n}${f.suffix ?? ''}`;
    }
    case 'date':
      return v === 'today' ? '' : shortDate(String(v));
    default:
      return String(v).trim();
  }
}

/** The `max` most telling non-empty values, in form order within each rank. */
export function tellingValues(template: Template, values: FieldValues, max = 2): string[] {
  const fields = [...(template.fields ?? [])]
    .map((f, i) => ({ f, i }))
    .filter(({ f }) => RANK[f.type] < 9)
    .sort((a, b) => RANK[a.f.type] - RANK[b.f.type] || (a.f.order ?? 0) - (b.f.order ?? 0) || a.i - b.i);
  const out: string[] = [];
  for (const { f } of fields) {
    const s = displayValue(f, values[f.id]);
    if (s && !out.includes(s)) out.push(s);
    if (out.length >= max) break;
  }
  return out;
}

/** Every non-empty value as text, for search. */
export function searchText(template: Template, values: FieldValues): string {
  return (template.fields ?? []).map((f) => displayValue(f, values[f.id]) || String(values[f.id] ?? '')).join(' ').toLowerCase();
}

/** A preset name to start from: the label's name and its most telling values ("Peptide vial – BPC-157 TB-500"). */
export function suggestPresetName(name: string, template: Template, values: FieldValues): string {
  const words = tellingValues(template, values).join(' ');
  const full = words ? `${name} – ${words}` : name;
  return full.length > PRESET_NAME_MAX ? `${full.slice(0, PRESET_NAME_MAX - 1).trimEnd()}…` : full;
}

/** Values limited to the fields a template still has (a preset saved from an older snapshot). */
export function valuesForFields(fields: readonly Field[] | undefined, values: FieldValues): FieldValues {
  const ids = new Set((fields ?? []).map((f) => f.id));
  return Object.fromEntries(Object.entries(values).filter(([k]) => ids.has(k)));
}
