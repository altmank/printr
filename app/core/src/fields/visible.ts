/**
 * `visibleIf` expressions: `a`, `!a`, `room=KITCHEN`, `signal!=DANGER`, `heat>=3`, combined with `&` (all) and `|` (any).
 * `&` binds tighter than `|`: `a&b|c` = (a and b) or c. A bare name is true when the field is non-empty.
 * `=`/`!=` match the field's text exactly (booleans compare as `true`/`false`).
 * `<`, `<=`, `>`, `>=` compare numbers; the right side must be a number, and a field that is empty or not a number is false.
 */
export type VisibleOp = 'set' | 'unset' | 'eq' | 'ne' | 'lt' | 'le' | 'gt' | 'ge';

export interface VisibleTerm {
  readonly name: string;
  readonly op: VisibleOp;
  readonly value: string;
}

const TERM = /^(!?)([A-Za-z][A-Za-z0-9_-]*)(?:(!=|<=|>=|=|<|>)(.*))?$/;
const OPS: Record<string, VisibleOp> = { '=': 'eq', '!=': 'ne', '<': 'lt', '<=': 'le', '>': 'gt', '>=': 'ge' };
const NUMBER = /^-?(\d+\.?\d*|\.\d+)$/;

/** Parse into OR-of-AND groups; undefined when malformed. */
export function parseVisibleIf(expr: string): VisibleTerm[][] | undefined {
  const groups: VisibleTerm[][] = [];
  for (const g of expr.split('|')) {
    const terms: VisibleTerm[] = [];
    for (const t of g.split('&')) {
      const m = TERM.exec(t.trim());
      if (!m || (m[1] && m[3])) return undefined;
      const op: VisibleOp = m[3] ? OPS[m[3]]! : m[1] ? 'unset' : 'set';
      const value = (m[4] ?? '').trim();
      if (isNumericOp(op) && !NUMBER.test(value)) return undefined;
      terms.push({ name: m[2]!, op, value });
    }
    groups.push(terms);
  }
  return groups;
}

function isNumericOp(op: VisibleOp): op is 'lt' | 'le' | 'gt' | 'ge' {
  return op === 'lt' || op === 'le' || op === 'gt' || op === 'ge';
}

/** Evaluate one term against a field's text and emptiness (an unchecked boolean is empty but reads `false`). */
export function testTerm(term: VisibleTerm, text: string, empty: boolean): boolean {
  switch (term.op) {
    case 'set': return !empty;
    case 'unset': return empty;
    case 'eq': return text === term.value;
    case 'ne': return text !== term.value;
  }
  const n = text.trim() === '' ? NaN : Number(text);
  if (Number.isNaN(n)) return false;
  const r = Number(term.value);
  switch (term.op) {
    case 'lt': return n < r;
    case 'le': return n <= r;
    case 'gt': return n > r;
    case 'ge': return n >= r;
  }
}
