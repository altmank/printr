/**
 * Field references inside element strings (`{name}`, `{name|fmt}`, ids inside `{=expr}`): finding unknown ones,
 * suggesting a likely field, and rewriting them when a field id changes. Syntax per core `parsePlaceholders`.
 */
import { BUILTIN_NAMES, parsePlaceholders, placeholderNames, type Element } from '@p1l/core';
import { exprTokens, isFieldId, placeholderSpans } from './placeholderSpans';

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
 * `text` with field id `from` renamed to `to` everywhere core reads it: `{from…}`, whole-id tokens inside `{=…}`
 * expressions (`mg` but not `mg1`), and nested refs in formatter arguments. Literal `{{from}}` is left alone.
 * A rename must never break a label: if the result would not read back as the same placeholders with `from` → `to`,
 * the text comes back unchanged.
 */
export function renameRefs(text: string, from: string, to: string): string {
  if (from === to || !isFieldId(from) || !isFieldId(to) || !text.includes('{')) return text;
  const next = renameUnchecked(text, from, to);
  return next !== text && sameShape(text, next, from, to) ? next : text;
}

function renameUnchecked(text: string, from: string, to: string): string {
  const edits: { a: number; b: number; s: string }[] = [];
  for (const sp of placeholderSpans(text)) {
    if (sp.headExact && sp.kind === 'ref' && sp.head === from) {
      const at = text.indexOf(from, sp.headStart);
      edits.push({ a: at, b: at + from.length, s: to });
    } else if (sp.headExact && sp.kind === 'expr') {
      for (const tok of exprTokens(text.slice(sp.exprStart, sp.headEnd)) ?? []) {
        if (tok.t === 'id' && tok.v === from) edits.push({ a: sp.exprStart + tok.at, b: sp.exprStart + tok.at + from.length, s: to });
      }
    }
    for (const [a, b] of sp.nested) {
      const inner = text.slice(a, b);
      const s = renameUnchecked(inner, from, to);
      if (s !== inner) edits.push({ a, b, s });
    }
  }
  let out = text;
  for (const e of edits.sort((x, y) => y.a - x.a)) out = out.slice(0, e.a) + e.s + out.slice(e.b);
  return out;
}

/** Same placeholders, literal text and formatters in both, with every use of `from` now `to`. */
function sameShape(before: string, after: string, from: string, to: string): boolean {
  const map = (n: string) => (n === from ? to : n);
  const shape = (t: string, m: (n: string) => string) =>
    JSON.stringify([
      parsePlaceholders(t).map((seg) => (seg.kind === 'text' ? seg.text : [seg.kind, seg.formatters.map((f) => f.name)])),
      placeholderNames(t).map(m),
    ]);
  return shape(before, map) === shape(after, (n) => n);
}

/** Renames field `from` → `to` (see `renameRefs`) in every string property of an element draft (nested params included; never `id`). */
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
