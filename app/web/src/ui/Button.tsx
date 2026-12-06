import { Loader2 } from 'lucide-react';
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import s from './Button.module.css';
import { cx } from './cx';
import { Tooltip } from './Tooltip';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: ReactNode;
  trailingIcon?: ReactNode;
  loading?: boolean;
  block?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', icon, trailingIcon, loading, block, className, children, disabled, type, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type ?? 'button'}
      className={cx(s.btn, s[variant], size !== 'md' && s[size], block && s.block, loading && s.loading, className)}
      disabled={disabled}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <Loader2 className={s.spinner} aria-hidden /> : icon}
      {children}
      {trailingIcon}
    </button>
  );
});

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  /** Accessible name; also the tooltip text. */
  label: string;
  icon: ReactNode;
  /** Keyboard shortcut shown in the tooltip, e.g. "⌘Z" or "V". */
  shortcut?: string;
  size?: ButtonSize;
  variant?: 'ghost' | 'secondary';
  /** Toggle state (active tool, bold on). */
  pressed?: boolean;
  tooltipSide?: 'top' | 'right' | 'bottom' | 'left';
  /** Skip the tooltip (when a visible label is already next to it). */
  noTooltip?: boolean;
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, icon, shortcut, size = 'md', variant = 'ghost', pressed, tooltipSide, noTooltip, className, type, ...rest },
  ref,
) {
  const button = (
    <button
      ref={ref}
      type={type ?? 'button'}
      aria-label={label}
      aria-pressed={pressed}
      className={cx(s.btn, s.icon, s[variant], size !== 'md' && s[size], pressed && s.pressed, className)}
      {...rest}
    >
      {icon}
    </button>
  );
  if (noTooltip) return button;
  return (
    <Tooltip content={label} shortcut={shortcut} side={tooltipSide}>
      {button}
    </Tooltip>
  );
});
