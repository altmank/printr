/**
 * Field references inside element strings (`{name}`, `{name|fmt}`): finding unknown ones, suggesting a likely
 * field, and rewriting them when a field id changes. Syntax per core `parsePlaceholders`.
 */
import { BUILTIN_NAMES, placeholderNames, type Element } from '@p1l/core';

const BUILTINS: ReadonlySet<string> = new Set(BUILTIN_NAMES);

/** Names referenced in `text` that are neither a field nor a built-in (`today`, `now`, …). In order, no repeats. */
export function unknownRefs(text: string, fieldIds: ReadonlySet<string>): string[] {
  return [...new Set(placeholderNames(text))].filter((n) => !fieldIds.has(n) && !BUILTINS.has(n));
}

function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cur = row[j]!;
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
  }
  return row[b.length]!;
}

/** The field the user most likely meant: same name ignoring case, else within 2 edits. */
export function suggestField(name: string, fieldIds: Iterable<string>): string | undefined {
  let best: string | undefined;
  let bestD = 3;
  for (const id of fieldIds) {
    const d = id.toLowerCase() === name.toLowerCase() ? 0 : distance(name.toLowerCase(), id.toLowerCase());
    if (d < bestD) {
      best = id;
      bestD = d;
    }
  }
  return best;
}

/**
 * `text` with every placeholder `{from…}` renamed to `{to…}`. Literal `{{from}}` is left alone.
 * Ids are core `Id`s (letters, digits, `_`, `-`), so they need no regex escaping.
 */
export function renameRefs(text: string, from: string, to: string): string {
  if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(from)) return text;
  return text.replace(new RegExp(String.raw`(?<!\{)\{(\s*)${from}(\s*)(?=[|}])`, 'g'), `{$1${to}$2`);
}

/** Rewrites `{from}` → `{to}` in every string property of an element draft (nested params included; never `id`). */
export function renameRefsIn(el: Element, from: string, to: string): void {
  const visit = (o: Record<string, unknown>) => {
    for (const [k, v] of Object.entries(o)) {
      if (k === 'id' || k === 'children') continue;
      if (typeof v === 'string') {
        const next = renameRefs(v, from, to);
        if (next !== v) o[k] = next;
      } else if (v && typeof v === 'object') visit(v as Record<string, unknown>);
    }
  };
  visit(el as unknown as Record<string, unknown>);
}
