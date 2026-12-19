/**
 * One print-form input per field type (text, multiline, number, date, choice, counter, boolean), plus the grouped
 * form that lists them in `order`.
 */
import { formatDate, parseDate, type ChoiceOption, type Field, type FieldValue } from '@p1l/core';
import { useId, type ReactNode } from 'react';
import { Field as FormField, NumberField, Segmented, Select, Switch, TextArea, TextField, cx } from '@/ui';
import { DATE_PRESETS, groupFields, joinSentences, lengthNote, linesNote, presetDate, stepPrecision, type CounterField } from './logic';
import s from './FieldInput.module.css';

export interface FieldInputProps {
  field: Field;
  value: FieldValue | undefined;
  onChange: (value: FieldValue) => void;
  /** Overflow warning from the preview for this field. */
  warning?: string | undefined;
  /** Counter: what the run prints, e.g. "L-001 → L-010". */
  range?: string | undefined;
  /** Counter: step override (else the field's step). */
  step?: number | undefined;
  onStepChange?: ((step: number) => void) | undefined;
  /** Empty on purpose (just cleared): don't flag a required field as an error yet. */
  quiet?: boolean | undefined;
}

function Note({ children, tone }: { children: ReactNode; tone?: 'warning' | undefined }) {
  return <span className={cx(s.note, tone === 'warning' && s.warning)}>{children}</span>;
}

/** Help text first, then the most important soft warning. */
function hintFor(help: string | undefined, notes: readonly ({ text: string; over: boolean } | undefined)[], warning: string | undefined) {
  const over = notes.find((n) => n?.over);
  const soft = notes.find((n) => n && !n.over);
  const parts: ReactNode[] = [];
  if (warning) parts.push(<Note key="w" tone="warning">{warning}</Note>);
  else if (over) parts.push(<Note key="o" tone="warning">{over.text}</Note>);
  const text = joinSentences([help, !warning && !over ? soft?.text : undefined]);
  if (text) parts.push(<Note key="h">{text}</Note>);
  return parts.length ? <span className={s.hints}>{parts}</span> : undefined;
}

const optionOf = (o: ChoiceOption) => (typeof o === 'string' ? { value: o, label: o } : { value: o.value, label: o.label ?? o.value });

function isEmptyRequired(field: Field, value: FieldValue | undefined): boolean {
  return Boolean(field.required) && (value === undefined || value === '' || value === false);
}

export function FieldInput({ field, value, onChange, warning, range, step, onStepChange, quiet }: FieldInputProps) {
  const listId = useId();
  const error = !quiet && isEmptyRequired(field, value) ? `${field.label} is required` : undefined;
  const str = typeof value === 'string' ? value : value === undefined ? '' : String(value);
  const label = field.label;

  switch (field.type) {
    case 'text':
      return (
        <FormField label={label} error={error} hint={hintFor(field.help, [lengthNote(str, field.maxLength)], warning)}>
          {(id) => (
            <TextField
              id={id}
              value={str}
              placeholder={field.placeholder}
              invalid={Boolean(error)}
              className={cx(warning && s.warnInput)}
              onChange={(e) => onChange(e.target.value)}
            />
          )}
        </FormField>
      );
    case 'multiline':
      return (
        <FormField
          label={label}
          error={error}
          hint={hintFor(field.help, [linesNote(str, field.maxLines), lengthNote(str, field.maxLength)], warning)}
        >
          {(id) => (
            <TextArea
              id={id}
              value={str}
              rows={Math.min(6, Math.max(2, field.maxLines ?? 3))}
              placeholder={field.placeholder}
              invalid={Boolean(error)}
              className={cx(warning && s.warnInput)}
              onChange={(e) => onChange(e.target.value)}
            />
          )}
        </FormField>
      );
    case 'number': {
      const n = typeof value === 'number' ? value : value === undefined || value === '' ? Number.NaN : Number(value);
      const limits =
        field.min !== undefined && field.max !== undefined ? `${field.min}–${field.max}${field.unit ? ` ${field.unit}` : ''}` : undefined;
      return (
        <FormField label={label} hint={hintFor(field.help ?? limits, [], warning)}>
          {() => (
            <NumberField
              aria-label={label}
              value={Number.isFinite(n) ? n : null}
              onChange={onChange}
              live
              {...(field.required ? {} : { onEmpty: () => onChange(''), placeholder: field.placeholder ?? 'Optional' })}
              suffix={field.unit}
              min={field.min}
              max={field.max}
              step={field.step ?? 1}
              precision={stepPrecision(field.step)}
              className={s.number}
            />
          )}
        </FormField>
      );
    }
    case 'date':
      return <DateInput field={field} value={str} onChange={onChange} warning={warning} error={error} />;
    case 'choice': {
      const options = field.options.map(optionOf);
      const hint = hintFor(field.help, [], warning);
      if (field.allowCustom) {
        return (
          <FormField label={label} error={error} hint={hint}>
            {(id) => (
              <>
                <TextField
                  id={id}
                  list={listId}
                  value={str}
                  placeholder={field.placeholder ?? options[0]?.label}
                  invalid={Boolean(error)}
                  onChange={(e) => onChange(e.target.value)}
                />
                <datalist id={listId}>
                  {options.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </datalist>
              </>
            )}
          </FormField>
        );
      }
      if (options.length <= 4) {
        return (
          <FormField label={label} error={error} hint={hint}>
            {() => <Segmented aria-label={label} full value={str || null} options={options} onChange={onChange} />}
          </FormField>
        );
      }
      const withEmpty = str === '' ? [{ value: '', label: field.placeholder ?? 'Choose…' }, ...options] : options;
      return (
        <FormField label={label} error={error} hint={hint}>
          {(id) => <Select id={id} value={str} options={withEmpty} onChange={(e) => onChange(e.target.value)} />}
        </FormField>
      );
    }
    case 'counter':
      return (
        <CounterInput field={field} value={value} onChange={onChange} warning={warning} range={range} step={step} onStepChange={onStepChange} />
      );
    case 'boolean':
      return (
        <div className={s.switchRow}>
          <Switch checked={value === true} onChange={onChange} label={label} />
          {hintFor(field.help, [], warning)}
        </div>
      );
  }
}

function DateInput({
  field, value, onChange, warning, error,
}: { field: Extract<Field, { type: 'date' }>; value: string; onChange: (v: string) => void; warning?: string | undefined; error?: string | undefined }) {
  const now = new Date();
  const parsed = value ? parseDate(value, now) : null;
  const printed = parsed ? formatDate(parsed, field.format ?? 'ddd D MMM YYYY') : undefined;
  return (
    <FormField label={field.label} error={error} hint={hintFor(field.help ?? (printed ? `Prints as ${printed}` : undefined), [], warning)}>
      {(id) => (
        <div className={s.dateRow}>
          <TextField id={id} type="date" value={value} invalid={Boolean(error)} onChange={(e) => onChange(e.target.value)} className={s.date} />
          <div className={s.chips} role="group" aria-label={`${field.label} presets`}>
            {DATE_PRESETS.map((p) => {
              const iso = presetDate(p, now);
              return (
                <button
                  key={p.label}
                  type="button"
                  className={s.chip}
                  aria-pressed={iso === value}
                  title={formatDate(parseDate(iso, now) ?? now, 'ddd D MMM YYYY')}
                  onClick={() => onChange(iso)}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </FormField>
  );
}

function CounterInput({
  field, value, onChange, warning, range, step, onStepChange,
}: Omit<FieldInputProps, 'field'> & { field: CounterField }) {
  const start = typeof value === 'number' ? value : Number(value ?? field.start ?? 1);
  const prints = joinSentences([field.pad ? `Zero-padded to ${field.pad} digits` : undefined, range ? `Prints ${range}` : undefined]);
  return (
    <FormField label={field.label} hint={hintFor(field.help, [prints ? { text: prints, over: false } : undefined], warning)}>
      {() => (
        <div className={s.counterRow}>
          <NumberField className={s.counterInput} aria-label={`${field.label} start`} prefix="Start" value={Number.isFinite(start) ? start : null} onChange={onChange} live step={1} />
          <NumberField
            className={s.counterInput}
            aria-label={`${field.label} step`}
            prefix="Step"
            value={step ?? field.step ?? 1}
            onChange={(n) => onStepChange?.(n)}
            step={1}
            disabled={!onStepChange}
          />
        </div>
      )}
    </FormField>
  );
}

export interface FieldFormProps {
  fields: readonly Field[];
  values: Readonly<Record<string, FieldValue | undefined>>;
  onChange: (id: string, value: FieldValue) => void;
  warnings: ReadonlyMap<string, string>;
  ranges: ReadonlyMap<string, string>;
  steps: Readonly<Record<string, number>>;
  onStepChange: (id: string, step: number) => void;
  /** Required fields just cleared: shown empty, not as errors (see FieldInputProps.quiet). */
  quiet?: ReadonlySet<string> | undefined;
}

/** All fields, grouped under headings and sorted by `order`. */
export function FieldForm({ fields, values, onChange, warnings, ranges, steps, onStepChange, quiet }: FieldFormProps) {
  return (
    <>
      {groupFields(fields).map((g) => (
        <section key={g.name ?? ''} className={s.group} aria-label={g.name}>
          {g.name && <h3 className={s.groupTitle}>{g.name}</h3>}
          {g.fields.map((f) => (
            <FieldInput
              key={f.id}
              field={f}
              value={values[f.id]}
              onChange={(v) => onChange(f.id, v)}
              warning={warnings.get(f.id)}
              range={ranges.get(f.id)}
              step={steps[f.id]}
              onStepChange={(n) => onStepChange(f.id, n)}
              quiet={quiet?.has(f.id)}
            />
          ))}
        </section>
      ))}
    </>
  );
}
