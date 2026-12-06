/**
 * Placeholder syntax: `{name}` or `{name|fmt|fmt:arg}` inside any string.
 * - `{{` and `}}` are literal braces.
 * - Inside a placeholder, `\|`, `\}` and `\` escape those characters in formatter arguments.
 * - A formatter's argument is everything after its first `:` (so `date:HH:mm` works).
 * - Arguments may contain nested `{field}` refs (no formatters), e.g. `{packed|add:{months}m}`.
 */
export interface Formatter {
  readonly name: string;
  /** Raw argument text after the first ':' (undefined when there is no ':'). */
  readonly arg: string | undefined;
}

export type Segment =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'ref'; readonly name: string; readonly formatters: readonly Formatter[]; readonly raw: string };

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
    if (!closed || !/^[A-Za-z][A-Za-z0-9_-]*$/.test(name)) {
      text += c; // not a placeholder: keep the brace literally
      i++;
      continue;
    }
    flush();
    const formatters = parts.slice(1).map((p): Formatter => {
      const k = p.indexOf(':');
      return k < 0 ? { name: p.trim(), arg: undefined } : { name: p.slice(0, k).trim(), arg: p.slice(k + 1) };
    });
    out.push({ kind: 'ref', name, formatters, raw: input.slice(i, j) });
    i = j;
  }
  flush();
  return out;
}

/** Ids referenced by placeholders in a string. */
export function placeholderNames(input: string): string[] {
  return parsePlaceholders(input).flatMap((s) => (s.kind === 'ref' ? [s.name] : []));
}
