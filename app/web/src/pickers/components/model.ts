/** Pure helpers behind the component browser: categories, search, and human-readable sizes and fields. */
import { DOTS_PER_MM, type Component, type Field } from '@p1l/core';

/** The component's category, or its id prefix before `/` (`pipes/flow-arrow` → `pipes`). */
export function categoryOf(c: Component): string {
  return c.category ?? (c.id.includes('/') ? c.id.slice(0, c.id.indexOf('/')) : 'other');
}

/** `pipes` → `Pipes`, `first-aid` → `First aid`. */
export function categoryLabel(id: string): string {
  const words = id.replace(/[-_]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export interface CategoryCount {
  id: string;
  label: string;
  count: number;
}

/** Categories present in `list`, alphabetical by label. */
export function categoriesOf(list: readonly Component[]): CategoryCount[] {
  const counts = new Map<string, number>();
  for (const c of list) counts.set(categoryOf(c), (counts.get(categoryOf(c)) ?? 0) + 1);
  return [...counts]
    .map(([id, count]) => ({ id, label: categoryLabel(id), count }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

/**
 * Filter by category (null = all) and a search query over name, tags, description and id. Every word of the query
 * must match somewhere. Name hits rank first, then tag hits, then the rest; ties keep name order.
 */
export function searchComponents(list: readonly Component[], query: string, category: string | null): Component[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const scored: { c: Component; score: number }[] = [];
  for (const c of list) {
    if (category !== null && categoryOf(c) !== category) continue;
    const name = c.name.toLowerCase();
    const tags = (c.tags ?? []).join(' ').toLowerCase();
    const rest = `${c.description ?? ''} ${c.id}`.toLowerCase();
    let score = 0;
    let ok = true;
    for (const w of words) {
      if (name.includes(w)) score += 3;
      else if (tags.includes(w)) score += 2;
      else if (rest.includes(w)) score += 1;
      else {
        ok = false;
        break;
      }
    }
    if (ok) scored.push({ c, score });
  }
  return scored.sort((a, b) => b.score - a.score || a.c.name.localeCompare(b.c.name)).map((s) => s.c);
}

/** Dots → mm with at most one decimal (336 → "42", 92 → "11.5"). */
export function mm(dots: number): string {
  return String(Math.round((dots / DOTS_PER_MM) * 10) / 10);
}

export function sizeMm(c: Component): string {
  return `${mm(c.size.w)} × ${mm(c.size.h)} mm`;
}

export function stretchLabel(c: Component): string {
  switch (c.stretch ?? 'none') {
    case 'x': return 'Stretches to any width';
    case 'y': return 'Stretches to any height';
    case 'both': return 'Stretches both ways';
    default: return 'Fixed size';
  }
}

const TYPE_LABELS: Record<Field['type'], string> = {
  text: 'Text',
  multiline: 'Text, several lines',
  number: 'Number',
  date: 'Date',
  choice: 'Choice',
  counter: 'Counter',
  boolean: 'On or off',
};

export function fieldTypeLabel(f: Field): string {
  return TYPE_LABELS[f.type];
}

/** What a field starts as: its choices, its default, or nothing. */
export function fieldDetail(f: Field): string | null {
  switch (f.type) {
    case 'choice':
      return f.options
        .map((o) => {
          const value = typeof o === 'string' ? o : o.value;
          const label = typeof o === 'string' ? o : (o.label ?? o.value);
          return value === f.default ? `${label} (default)` : label;
        })
        .join(' · ');
    case 'boolean': return f.default === undefined ? null : f.default ? 'On' : 'Off';
    case 'date': return f.default === 'today' ? 'Today' : (f.default ?? null);
    case 'counter': return `Starts at ${f.start ?? f.default ?? 1}`;
    case 'number': return f.default === undefined ? null : `${f.default}${f.unit ? ` ${f.unit}` : ''}`;
    default: return f.default ? `“${f.default}”` : null;
  }
}

export function fieldCountLabel(c: Component): string {
  const n = c.params?.length ?? 0;
  return n === 1 ? '1 field' : `${n} fields`;
}
