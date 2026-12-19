/**
 * Where placeholders sit in raw text, for editing it in place (renaming ids, chips, caret-aware inserts). Core
 * `parsePlaceholders` gives values, not positions; this scanner follows its rules exactly (`{{`/`}}` literals, `\`
 * escapes, nested `{…}` in formatter arguments, `{=expr}`), and the tests cross-check it against core.
 */

const ID_RE = /^[A-Za-z][A-Za-z0-9_-]*$/;

export interface PlaceholderSpan {
  readonly kind: 'ref' | 'expr';
  /** Raw [start, end) of the whole placeholder, braces included. */
  readonly start: number;
  readonly end: number;
  /** Raw [headStart, headEnd) of the part before the first `|` (the id, or `=expr`), whitespace included. */
  readonly headStart: number;
  readonly headEnd: number;
  /** True when the raw head is exactly what core reads (no `\` escapes, no nested braces): safe to edit in place. */
  readonly headExact: boolean;
  /** The id (ref), or the expression text after `=` (expr), as core reads it. */
  readonly head: string;
  /** For `expr`: raw index just after the `=`. */
  readonly exprStart: number;
  /** Raw [start, end) of each nested `{…}` inside formatter arguments. */
  readonly nested: readonly (readonly [number, number])[];
}

/** Placeholders in `input`, in order, as core `parsePlaceholders` finds them. */
export function placeholderSpans(input: string): PlaceholderSpan[] {
  const out: PlaceholderSpan[] = [];
  let i = 0;
  while (i < input.length) {
    const c = input[i]!;
    if ((c === '{' && input[i + 1] === '{') || (c === '}' && input[i + 1] === '}')) { i += 2; continue; }
    if (c !== '{') { i++; continue; }
    let j = i + 1;
    let head = '';
    let headEnd = -1;
    let headExact = true;
    const nested: [number, number][] = [];
    let closed = false;
    while (j < input.length) {
      const d = input[j]!;
      const inHead = headEnd < 0;
      if (d === '\\' && j + 1 < input.length) {
        if (inHead) { head += input[j + 1]; headExact = false; }
        j += 2;
        continue;
      }
      if (d === '{') {
        const end = input.indexOf('}', j);
        if (end < 0) { if (inHead) head += d; j++; continue; }
        if (inHead) { head += input.slice(j, end + 1); headExact = false; } else nested.push([j, end + 1]);
        j = end + 1;
        continue;
      }
      if (d === '|') { if (inHead) headEnd = j; j++; continue; }
      if (d === '}') { if (inHead) headEnd = j; closed = true; j++; break; }
      if (inHead) head += d;
      j++;
    }
    const name = head.trim();
    const isExpr = name.startsWith('=');
    if (!closed || (!isExpr && !ID_RE.test(name))) { i++; continue; }
    out.push({
      kind: isExpr ? 'expr' : 'ref',
      start: i,
      end: j,
      headStart: i + 1,
      headEnd,
      headExact,
      head: isExpr ? name.slice(1) : name,
      exprStart: isExpr ? input.indexOf('=', i + 1) + 1 : -1,
      nested,
    });
    i = j;
  }
  return out;
}

export interface ExprToken {
  readonly t: 'num' | 'id' | 'op';
  readonly v: string;
  /** Index in the expression text. */
  readonly at: number;
}

const ID = /[A-Za-z][A-Za-z0-9_-]*/y;
const NUM = /(?:\d+(?:\.\d+)?|\.\d+)/y;

/** Tokens of an `{=…}` expression, by core's rules (`expr.ts`), or undefined where core reports a token error. */
export function exprTokens(src: string): ExprToken[] | undefined {
  const out: ExprToken[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (/\s/.test(c)) { i++; continue; }
    if ('+-*/()'.includes(c)) { out.push({ t: 'op', v: c, at: i }); i++; continue; }
    NUM.lastIndex = i;
    const n = NUM.exec(src);
    if (n) {
      if (/[A-Za-z_]/.test(src[NUM.lastIndex] ?? '')) return undefined;
      out.push({ t: 'num', v: n[0], at: i });
      i = NUM.lastIndex;
      continue;
    }
    ID.lastIndex = i;
    const id = ID.exec(src);
    if (!id) return undefined;
    out.push({ t: 'id', v: id[0], at: i });
    i = ID.lastIndex;
  }
  return out;
}

export const isFieldId = (s: string): boolean => ID_RE.test(s);
