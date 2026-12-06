import { Check, ChevronDown, Minus } from 'lucide-react';
import { Checkbox as RCheckbox, Switch as RSwitch } from 'radix-ui';
import {
  forwardRef,
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import s from './controls.module.css';
import { cx } from './cx';

export const TextField = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }>(
  function TextField({ className, invalid, ...rest }, ref) {
    return <input ref={ref} className={cx(s.input, invalid && s.invalid, className)} aria-invalid={invalid || undefined} {...rest} />;
  },
);

export const TextArea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }>(
  function TextArea({ className, invalid, ...rest }, ref) {
    return <textarea ref={ref} className={cx(s.input, invalid && s.invalid, className)} aria-invalid={invalid || undefined} {...rest} />;
  },
);

export interface SelectOption {
  value: string;
  label: string;
}

/** Native select (best on touch and for accessibility), styled to match. */
export function Select({
  options,
  className,
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement> & { options: SelectOption[] }) {
  return (
    <span className={cx(s.selectWrap, className)}>
      <select className={cx(s.input, s.select)} {...rest}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDown className={s.selectChevron} aria-hidden />
    </span>
  );
}

export interface FieldProps {
  label: string;
  hint?: ReactNode;
  error?: string | undefined;
  /** Renders the control; receives the id to put on it. */
  children: (id: string) => ReactNode;
  className?: string;
}

/** Label + control + hint/error, for forms (quick print, settings, dialogs). */
export function Field({ label, hint, error, children, className }: FieldProps) {
  const id = useId();
  return (
    <div className={cx(s.field, className)}>
      <label className={s.fieldLabel} htmlFor={id}>
        {label}
      </label>
      {children(id)}
      {error ? <span className={s.fieldError}>{error}</span> : hint && <span className={s.fieldHint}>{hint}</span>}
    </div>
  );
}

export interface ToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: ReactNode;
  disabled?: boolean;
  'aria-label'?: string;
}

export function Switch({ checked, onChange, label, disabled, ...aria }: ToggleProps) {
  const control = (
    <RSwitch.Root className={s.switch} checked={checked} onCheckedChange={onChange} disabled={disabled} aria-label={aria['aria-label']}>
      <RSwitch.Thumb className={s.switchThumb} />
    </RSwitch.Root>
  );
  return label ? (
    <label className={s.inlineLabel}>
      {control}
      {label}
    </label>
  ) : (
    control
  );
}

export function Checkbox({
  checked,
  onChange,
  label,
  disabled,
  ...aria
}: Omit<ToggleProps, 'checked'> & { checked: boolean | 'indeterminate' }) {
  const control = (
    <RCheckbox.Root
      className={s.checkbox}
      checked={checked}
      onCheckedChange={(v) => onChange(v === true)}
      disabled={disabled}
      aria-label={aria['aria-label']}
    >
      <RCheckbox.Indicator>{checked === 'indeterminate' ? <Minus /> : <Check strokeWidth={3} />}</RCheckbox.Indicator>
    </RCheckbox.Root>
  );
  return label ? (
    <label className={s.inlineLabel}>
      {control}
      {label}
    </label>
  ) : (
    control
  );
}
