/**
 * Fields: a template's input parameters (filled in at print time). Components use the same shape for `params`.
 * Values reach strings through placeholders: `{fieldId}`, `{fieldId|formatter|formatter:arg}`.
 */
import { z } from 'zod';
import { Id } from './common.ts';

const fieldBase = {
  id: Id,
  /** Label shown in the print form. */
  label: z.string(),
  /** One-line hint under the input. */
  help: z.string().optional(),
  /** Input placeholder (greyed example text), not a value. */
  placeholder: z.string().optional(),
  required: z.boolean().optional(),
  /** Print-form section heading; fields with the same group sit together. */
  group: z.string().optional(),
  /** Sort key in the print form (lower first; ties keep declaration order). */
  order: z.number().optional(),
};

export const TextField = z.strictObject({
  ...fieldBase,
  type: z.literal('text'),
  default: z.string().optional(),
  /** Soft limit: the form warns past it. */
  maxLength: z.number().int().min(1).optional(),
});

export const MultilineField = z.strictObject({
  ...fieldBase,
  type: z.literal('multiline'),
  default: z.string().optional(),
  maxLength: z.number().int().min(1).optional(),
  /** Soft limit on lines. */
  maxLines: z.number().int().min(1).optional(),
});

export const NumberField = z.strictObject({
  ...fieldBase,
  type: z.literal('number'),
  default: z.number().optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  step: z.number().positive().optional(),
  /** Display unit in the form, e.g. "kg" (not printed unless a string uses it). */
  unit: z.string().optional(),
});

/** ISO date `YYYY-MM-DD`, or `today`. */
export const DateValue = z.union([z.literal('today'), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'dates are YYYY-MM-DD or "today"')]);

export const DateField = z.strictObject({
  ...fieldBase,
  type: z.literal('date'),
  default: DateValue.optional(),
  /** Default display format when a placeholder has no date formatter (e.g. "DD MMM YYYY"). */
  format: z.string().optional(),
});

export const ChoiceOption = z.union([
  z.string(),
  z.strictObject({ value: z.string(), label: z.string().optional() }),
]);
export type ChoiceOption = z.infer<typeof ChoiceOption>;

export const ChoiceField = z.strictObject({
  ...fieldBase,
  type: z.literal('choice'),
  options: z.array(ChoiceOption).min(1),
  default: z.string().optional(),
  /** Combobox: the user may type a value that isn't in `options`. */
  allowCustom: z.boolean().optional(),
  /** Soft limit on a custom value (with `allowCustom`): the form warns past it. */
  maxLength: z.number().int().min(1).optional(),
});

/**
 * Serial number. Printing N copies prints start, start+step, …; the print flow may persist the next value.
 * Its value in placeholders is the number; use `{serial|pad:4}` or set `pad` for zero-padding by default.
 */
export const CounterField = z.strictObject({
  ...fieldBase,
  type: z.literal('counter'),
  /** First value (default 1). Also the default. */
  start: z.number().int().optional(),
  step: z.number().int().optional(),
  /** Default zero-padding width when a placeholder has no `pad` formatter. */
  pad: z.number().int().min(1).max(12).optional(),
  /** Text around the number, e.g. `WS-` + 00042. The value becomes text when either is set. */
  prefix: z.string().optional(),
  suffix: z.string().optional(),
  default: z.number().int().optional(),
});

export const BooleanField = z.strictObject({
  ...fieldBase,
  type: z.literal('boolean'),
  default: z.boolean().optional(),
});

export const Field = z.discriminatedUnion('type', [
  TextField, MultilineField, NumberField, DateField, ChoiceField, CounterField, BooleanField,
]);
export type Field = z.infer<typeof Field>;
export type FieldType = Field['type'];

/** A value supplied for a field at print time. Dates are `YYYY-MM-DD` strings (or `today`). */
export type FieldValue = string | number | boolean;
export type FieldValues = Readonly<Record<string, FieldValue | undefined>>;

/** A named set of example values (for text-fit checks, thumbnails, and the designer's "try values" menu). */
export const Sample = z.strictObject({
  name: z.string(),
  values: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
});
export type Sample = z.infer<typeof Sample>;
