import { Search, X } from 'lucide-react';
import { forwardRef, useEffect, type KeyboardEvent, type RefObject } from 'react';
import { cx, Kbd } from '@/ui';
import s from './SearchField.module.css';

export interface SearchFieldProps {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  /** Show the ⌘K hint (desktop). */
  hint?: boolean;
  size?: 'md' | 'lg';
  className?: string;
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

/** Search input with a leading icon, a shortcut hint and a clear button. Esc clears, then blurs. */
export const SearchField = forwardRef<HTMLInputElement, SearchFieldProps>(function SearchField(
  { value, onChange, placeholder, hint, size = 'md', className },
  ref,
) {
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    if (value) onChange('');
    else e.currentTarget.blur();
  };
  return (
    <div className={cx(s.wrap, size === 'lg' && s.lg, className)}>
      <Search className={s.icon} aria-hidden />
      <input
        ref={ref}
        type="search"
        className={s.input}
        value={value}
        placeholder={placeholder}
        aria-label={placeholder}
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="search"
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
      />
      {value ? (
        <button type="button" className={s.clear} aria-label="Clear search" onClick={() => onChange('')}>
          <X />
        </button>
      ) : (
        hint && (
          <span className={s.hint} aria-hidden>
            <Kbd>{isMac ? '⌘K' : 'Ctrl K'}</Kbd>
          </span>
        )
      )}
    </div>
  );
});

/** ⌘K / Ctrl+K anywhere, or `/` outside text fields, focuses (and selects) the search input. */
export function useSearchHotkeys(ref: RefObject<HTMLInputElement | null>) {
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const el = ref.current;
      if (!el) return;
      const t = e.target;
      const typing = t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
      if ((e.key === 'k' || e.key === 'K') && (e.metaKey || e.ctrlKey) && !e.altKey) {
        e.preventDefault();
        el.focus();
        el.select();
      } else if (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        el.focus();
        el.select();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ref]);
}
