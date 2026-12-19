/**
 * Placeholder syntax: `{name}` or `{name|fmt|fmt:arg}` inside any string.
 * - `{{` and `}}` are literal braces.
 * - Inside a placeholder, `\|`, `\}` and `\` escape those characters in formatter arguments.
 * - A formatter's argument is everything after its first `:` (so `date:HH:mm` works).
 * - Arguments may contain nested `{field}` refs (no formatters), e.g. `{packed|add:{months}m}`.
 * - `{=expr|fmt}` is a computed value: `expr` is arithmetic over field ids (see `expr.ts`), e.g. `{=w * h|fixed:1}`.
 */
import { parseExpr } from './expr.ts';

export interface Formatter {
  readonly name: string;
  /** Raw argument text after the first ':' (undefined when there is no ':'). */
  readonly arg: string | undefined;
}

export type Segment =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'ref'; readonly name: string; readonly formatters: readonly Formatter[]; readonly raw: string }
  /** `{=expr|fmt}`: `expr` is the text after `=`, not yet parsed (it may be invalid; see `parseExpr`). */
  | { readonly kind: 'expr'; readonly expr: string; readonly formatters: readonly Formatter[]; readonly raw: string };

export function parsePlaceholders(input: string): Segment[] {
  const out: Segment[] = [];
  let text = '';
  let i = 0;
  const flush = () => {
    if (text) out.push({ kind: 'text', text });
    text = '';
  };
  while (i < input.length) {
    const c = input[i]!;
    if (c === '{' && input[i + 1] === '{') { text += '{'; i += 2; continue; }
    if (c === '}' && input[i + 1] === '}') { text += '}'; i += 2; continue; }
    if (c !== '{') { text += c; i++; continue; }
    // parse {...}
    let j = i + 1;
    const parts: string[] = [];
    let cur = '';
    let closed = false;
    while (j < input.length) {
      const d = input[j]!;
      if (d === '\\' && j + 1 < input.length) { cur += input[j + 1]; j += 2; continue; }
      if (d === '{') {
        // A nested `{field}` inside a formatter argument, interpolated before the formatter runs.
        const end = input.indexOf('}', j);
        if (end < 0) { cur += d; j++; continue; }
        cur += input.slice(j, end + 1);
        j = end + 1;
        continue;
      }
      if (d === '|') { parts.push(cur); cur = ''; j++; continue; }
      if (d === '}') { parts.push(cur); closed = true; j++; break; }
      cur += d;
      j++;
    }
    const name = (parts[0] ?? '').trim();
    const isExpr = name.startsWith('=');
    if (!closed || (!isExpr && !/^[A-Za-z][A-Za-z0-9_-]*$/.test(name))) {
      text += c; // not a placeholder: keep the brace literally
      i++;
      continue;
    }
    flush();
    const formatters = parts.slice(1).map((p): Formatter => {
      const k = p.indexOf(':');
      return k < 0 ? { name: p.trim(), arg: undefined } : { name: p.slice(0, k).trim(), arg: p.slice(k + 1) };
    });
    const raw = input.slice(i, j);
    out.push(isExpr ? { kind: 'expr', expr: name.slice(1), formatters, raw } : { kind: 'ref', name, formatters, raw });
    i = j;
  }
  flush();
  return out;
}

/**
 * Ids referenced by placeholders in a string: `{id}`, the ids inside valid `{=…}` expressions, and refs nested in
 * formatter arguments (`{packed|add:{months}m}` → packed, months).
 */
export function placeholderNames(input: string): string[] {
  return parsePlaceholders(input).flatMap((s) => {
    if (s.kind === 'text') return [];
    const own = s.kind === 'ref' ? [s.name] : ((p) => (p.ok ? [...p.refs] : []))(parseExpr(s.expr));
    return [...own, ...s.formatters.flatMap((f) => (f.arg?.includes('{') ? placeholderNames(f.arg) : []))];
  });
}
