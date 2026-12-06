import type { CatalogCategory } from '@/library/catalog';
import { cx } from '@/ui';
import s from './CategoryChips.module.css';

export interface CategoryChipsProps {
  categories: readonly CatalogCategory[];
  /** Selected category id; undefined = All. */
  value: string | undefined;
  onChange: (id: string | undefined) => void;
  /** Items per category id, shown as a quiet count. */
  counts?: ReadonlyMap<string, number>;
  /** One scrolling line instead of wrapping (phone). */
  scroll?: boolean;
  className?: string;
}

/** "All" plus one chip per category. Single choice; picking the active chip again goes back to All. */
export function CategoryChips({ categories, value, onChange, counts, scroll, className }: CategoryChipsProps) {
  const chip = (id: string | undefined, name: string) => {
    const on = value === id;
    const n = id ? counts?.get(id) : undefined;
    return (
      <button
        key={id ?? '*'}
        type="button"
        className={cx(s.chip, on && s.on)}
        aria-pressed={on}
        onClick={() => onChange(on ? undefined : id)}
      >
        {name}
        {n !== undefined && <span className={s.count}>{n}</span>}
      </button>
    );
  };
  return (
    <div className={cx(s.chips, scroll && s.scroll, className)} role="toolbar" aria-label="Categories">
      {chip(undefined, 'All')}
      {categories.map((c) => chip(c.id, c.name))}
    </div>
  );
}
