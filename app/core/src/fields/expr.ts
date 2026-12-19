/**
 * Computed values: the expression inside an `{=…}` placeholder, e.g. `{=dose / 100 / bac * mg1 * 1000|fixed:0}`.
 * Grammar: number literals (`2`, `2.5`, `.5`), field ids, `+ - * /`, parentheses and unary minus; `*` and `/` bind
 * tighter than `+` and `-`, and operators of equal precedence group left to right.
 * Ids use the field id charset, `-` included, so `a-b` is one id: write `a - b` to subtract.
 */
import type { Value } from './resolve.ts';

export type Expr =
  | { readonly k: 'num'; readonly v: number }
  | { readonly k: 'ref'; readonly name: string }
  | { readonly k: 'neg'; readonly e: Expr }
  | { readonly k: 'bin'; readonly op: '+' | '-' | '*' | '/'; readonly a: Expr; readonly b: Expr };

export type ExprParse =
  | { readonly ok: true; readonly expr: Expr; readonly refs: readonly string[] }
  | { readonly ok: false; readonly error: string };

type Token = { readonly t: 'num'; readonly v: number; readonly at: number }
  | { readonly t: 'id'; readonly v: string; readonly at: number }
  | { readonly t: 'op'; readonly v: string; readonly at: number };

const ID = /[A-Za-z][A-Za-z0-9_-]*/y;
const NUM = /(?:\d+(?:\.\d+)?|\.\d+)/y;

function tokenize(src: string): Token[] | string {
  const out: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (/\s/.test(c)) { i++; continue; }
    if ('+-*/()'.includes(c)) { out.push({ t: 'op', v: c, at: i }); i++; continue; }
    NUM.lastIndex = i;
    const n = NUM.exec(src);
    if (n) {
      if (/[A-Za-z_]/.test(src[NUM.lastIndex] ?? '')) return `"${src.slice(i, NUM.lastIndex + 1)}" is not a number or a field id`;
      out.push({ t: 'num', v: Number(n[0]), at: i }); i = NUM.lastIndex; continue;
    }
    ID.lastIndex = i;
    const id = ID.exec(src);
    if (id) { out.push({ t: 'id', v: id[0], at: i }); i = ID.lastIndex; continue; }
    return `unexpected "${c}" at character ${i + 1}`;
  }
  return out;
}

/** Parse an expression (the text after `{=`). Never throws. */
export function parseExpr(src: string): ExprParse {
  const tokens = tokenize(src);
  if (typeof tokens === 'string') return { ok: false, error: tokens };
  if (tokens.length === 0) return { ok: false, error: 'empty expression' };
  const refs = new Set<string>();
  let p = 0;
  const peek = (): Token | undefined => tokens[p];
  const isOp = (tok: Token | undefined, ops: string): tok is Token & { t: 'op' } => tok?.t === 'op' && ops.includes(tok.v);
  const describe = (tok: Token | undefined) => (tok ? `"${String(tok.v)}" at character ${tok.at + 1}` : 'end of expression');
  class Fail {
    readonly message: string;
    constructor(message: string) { this.message = message; }
  }

  const primary = (): Expr => {
    const tok = peek();
    if (!tok) throw new Fail('expression ends too early');
    p++;
    if (tok.t === 'num') return { k: 'num', v: tok.v };
    if (tok.t === 'id') { refs.add(tok.v); return { k: 'ref', name: tok.v }; }
    if (tok.v === '-') return { k: 'neg', e: primary() };
    if (tok.v === '(') {
      const e = sum();
      if (!isOp(peek(), ')')) throw new Fail(`missing ")" before ${describe(peek())}`);
      p++;
      return e;
    }
    throw new Fail(`unexpected ${describe(tok)}`);
  };
  const product = (): Expr => {
    let a = primary();
    for (let tok = peek(); isOp(tok, '*/'); tok = peek()) {
      p++;
      a = { k: 'bin', op: tok.v as '*' | '/', a, b: primary() };
    }
    return a;
  };
  const sum = (): Expr => {
    let a = product();
    for (let tok = peek(); isOp(tok, '+-'); tok = peek()) {
      p++;
      a = { k: 'bin', op: tok.v as '+' | '-', a, b: product() };
    }
    return a;
  };

  try {
    const expr = sum();
    if (p < tokens.length) throw new Fail(`unexpected ${describe(peek())}`);
    return { ok: true, expr, refs: [...refs] };
  } catch (e) {
    if (e instanceof Fail) return { ok: false, error: e.message };
    throw e;
  }
}

/**
 * Evaluate with `lookup` giving each id's number. `undefined` when a ref has no number, on division by zero, or when
 * any step is not finite.
 */
export function evalExpr(e: Expr, lookup: (name: string) => number | undefined): number | undefined {
  const go = (x: Expr): number | undefined => {
    switch (x.k) {
      case 'num': return x.v;
      case 'ref': return lookup(x.name);
      case 'neg': { const v = go(x.e); return v === undefined ? undefined : -v; }
      case 'bin': {
        const a = go(x.a);
        if (a === undefined) return undefined;
        const b = go(x.b);
        if (b === undefined) return undefined;
        const r = x.op === '+' ? a + b : x.op === '-' ? a - b : x.op === '*' ? a * b : b === 0 ? Number.NaN : a / b;
        return Number.isFinite(r) ? r : undefined;
      }
    }
  };
  const r = go(e);
  return r !== undefined && Number.isFinite(r) ? r : undefined;
}

// A leading number: "5", "-2.5", ".5", "5 mg", "1,5" (decimal comma), "1,234.5" (thousands commas before a decimal point).
const LEADING_NUMBER = /^\s*([+-]?)(\d{1,3}(?:,\d{3})+\.\d+|\d+(?:[.,]\d+)?|[.,]\d+)/;

/** A field value as an expression operand: numbers as they are, strings by their leading number, else `undefined`. */
export function toExprNumber(v: Value): number | undefined {
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (typeof v !== 'string') return undefined;
  const m = LEADING_NUMBER.exec(v);
  if (!m) return undefined;
  const digits = m[2]!.includes('.') ? m[2]!.replaceAll(',', '') : m[2]!.replace(',', '.');
  const n = Number(m[1] + digits);
  return Number.isFinite(n) ? n : undefined;
}

/** Default text for a computed number: at most 2 decimals, trailing zeros trimmed (`0.25`, `250`, `1.5`). */
export function formatExprNumber(n: number): string {
  const r = Number(n.toFixed(2));
  return String(r === 0 ? 0 : r);
}
