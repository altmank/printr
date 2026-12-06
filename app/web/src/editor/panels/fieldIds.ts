/** Field id rules (core `Id`: a letter first, then letters, digits, `_`, `-`) and helpers for the Fields panel. */
import type { ChoiceOption, Field, FieldType } from '@p1l/core';

export const FIELD_ID_RE = /^[A-Za-z][A-Za-z0-9_-]*$/;

/**
 * Why `id` can't be used for the field currently called `current`, or null when it's fine.
 * `taken` = every id in the document (fields, elements, zones): placeholders and ids share one namespace.
 */
export function fieldIdError(id: string, current: string, taken: ReadonlySet<string>): string | null {
  if (id === current) return null;
  if (id.length === 0) return 'Give the field an id.';
  if (!/^[A-Za-z]/.test(id)) return 'Start with a letter.';
  if (!FIELD_ID_RE.test(id)) return 'Use letters, digits, _ and - only.';
  if (taken.has(id)) return `“${id}” is already used.`;
  return null;
}

/** The words of a human label, accents folded and punctuation dropped. */
const labelWords = (label: string): string[] =>
  label
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);

/** A snake_case id from a human label ("Best before" → "best_before"); empty when nothing usable is left. */
export function idFromLabel(label: string): string {
  return labelWords(label).join('_').toLowerCase().replace(/^[^A-Za-z]+/, '');
}

/** The camelCase id older documents derived from a label ("Best before" → "bestBefore"); still counts as automatic. */
function legacyIdFromLabel(label: string): string {
  const id = labelWords(label).map((w, i) => (i === 0 ? w.toLowerCase() : w[0]!.toUpperCase() + w.slice(1).toLowerCase())).join('');
  return id.replace(/^[^A-Za-z]+/, '');
}

/**
 * True while a field's id is still automatic: the "Add field" default (`field`, `field2`…), or derived from its label
 * (snake_case, optionally with the `_2` suffix that made it unique, or the camelCase older documents used).
 */
export function isAutoId(field: Pick<Field, 'id' | 'label'>): boolean {
  if (/^field\d*$/.test(field.id)) return true;
  const base = idFromLabel(field.label);
  if (base && (field.id === base || (field.id.startsWith(`${base}_`) && /^\d+$/.test(field.id.slice(base.length + 1))))) return true;
  const legacy = legacyIdFromLabel(field.label);
  return legacy !== '' && field.id === legacy;
}

/**
 * The id a field with an automatic id should take when its label becomes `label` (made unique against `taken`,
 * which may contain the field's own id). Undefined when the id was set by hand, or nothing usable comes from the label.
 */
export function autoIdFor(field: Pick<Field, 'id' | 'label'>, label: string, taken: ReadonlySet<string>): string | undefined {
  if (!isAutoId(field)) return undefined;
  const base = idFromLabel(label);
  if (!base) return undefined;
  let id = base;
  for (let n = 2; id !== field.id && taken.has(id); n++) id = `${base}_${n}`;
  return id === field.id ? undefined : id;
}

/** Keys every field type shares; everything else is type-specific. */
const BASE_KEYS = new Set(['id', 'label', 'help', 'placeholder', 'required', 'group', 'order', 'type']);

/**
 * Patch that turns `field` into `type`: clears every type-specific key (undefined = delete) and seeds what the new
 * type requires (choice needs at least one option). Values that still make sense are kept (text ↔ multiline default).
 */
export function retypePatch(field: Field, type: FieldType): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  for (const k of Object.keys(field)) if (!BASE_KEYS.has(k)) patch[k] = undefined;
  patch.type = type;
  const textish = (t: FieldType) => t === 'text' || t === 'multiline';
  if (textish(field.type) && textish(type) && 'default' in field && field.default !== undefined) patch.default = field.default;
  if (type === 'choice') {
    const seed = 'default' in field && typeof field.default === 'string' && field.default ? field.default : 'Option 1';
    patch.options = [seed];
  }
  return patch;
}

/** The stored value of a choice option. */
export const optionValue = (o: ChoiceOption): string => (typeof o === 'string' ? o : o.value);
/** The text shown for a choice option. */
export const optionLabel = (o: ChoiceOption): string => (typeof o === 'string' ? o : (o.label ?? o.value));

/** Human name of each field type, in menu order. */
export const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  text: 'Text',
  multiline: 'Multi-line text',
  number: 'Number',
  date: 'Date',
  choice: 'Choice',
  counter: 'Counter (serial)',
  boolean: 'Yes / no',
};
