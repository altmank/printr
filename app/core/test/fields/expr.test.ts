import { describe, expect, it } from 'vitest';
import { evalExpr, formatExprNumber, parseExpr, toExprNumber } from '../../src/fields/expr.ts';
import { parsePlaceholders, placeholderNames } from '../../src/fields/placeholders.ts';
import { resolveFields } from '../../src/fields/resolve.ts';
import { parseComponent, parseTemplate, type Issue } from '../../src/schema/validate.ts';
import type { Field } from '../../src/schema/fields.ts';

const now = new Date(2026, 11, 6, 9, 0, 0);

/** Evaluate with plain numbers for ids. */
function calc(src: string, vars: Record<string, number> = {}): number | undefined {
  const p = parseExpr(src);
  if (!p.ok) throw new Error(p.error);
  return evalExpr(p.expr, (n) => vars[n]);
}

describe('parseExpr / evalExpr', () => {
  it('follows precedence, left-to-right grouping and parentheses', () => {
    expect(calc('1 + 2 * 3')).toBe(7);
    expect(calc('(1 + 2) * 3')).toBe(9);
    expect(calc('10 - 4 - 3')).toBe(3);
    expect(calc('100 / 10 / 2')).toBe(5);
    expect(calc('2 * (3 + (4 - 1)) / 4')).toBe(3);
  });

  it('handles unary minus and decimals', () => {
    expect(calc('-3 + 5')).toBe(2);
    expect(calc('-(2 + 3) * 2')).toBe(-10);
    expect(calc('4 - -2')).toBe(6);
    expect(calc('-a * 2', { a: 3 })).toBe(-6);
    expect(calc('2.5 * .5')).toBe(1.25);
    expect(calc('1.5+1.5')).toBe(3);
  });

  it('reads ids with the field charset; a - b with spaces subtracts', () => {
    expect(calc('mg_1 * 2', { mg_1: 4 })).toBe(8);
    expect(calc('a-b', { 'a-b': 7, a: 1, b: 1 })).toBe(7);
    expect(calc('a - b', { a: 5, b: 2 })).toBe(3);
    expect(parseExpr('dose / 100 / bac * mg1 + bac')).toMatchObject({ ok: true, refs: ['dose', 'bac', 'mg1'] });
  });

  it('reports syntax errors without throwing', () => {
    for (const bad of ['', '   ', '1 +', '(1 + 2', '1 + 2)', '2 3', '* 2', '1 % 2', '2a', 'a b', '1,5']) {
      const p = parseExpr(bad);
      expect(p.ok, bad).toBe(false);
    }
    expect(parseExpr('(1 + 2')).toEqual({ ok: false, error: 'missing ")" before end of expression' });
    expect(parseExpr('1 % 2')).toEqual({ ok: false, error: 'unexpected "%" at character 3' });
  });

  it('is undefined for a missing operand, division by zero and non-finite steps', () => {
    expect(calc('a + 1')).toBeUndefined();
    expect(calc('1 / 0')).toBeUndefined();
    expect(calc('1 / (a - a)', { a: 2 })).toBeUndefined();
    expect(calc('0 / 5')).toBe(0);
  });
});

describe('toExprNumber / formatExprNumber', () => {
  it('reads the leading number of a value', () => {
    expect(toExprNumber(5)).toBe(5);
    expect(toExprNumber('2.5')).toBe(2.5);
    expect(toExprNumber(' 5 mg')).toBe(5);
    expect(toExprNumber('1,5')).toBe(1.5);
    expect(toExprNumber('1,5 ml')).toBe(1.5);
    expect(toExprNumber('-0.5')).toBe(-0.5);
    expect(toExprNumber('.5')).toBe(0.5);
    expect(toExprNumber('1,234.5')).toBe(1234.5);
    expect(toExprNumber('0012')).toBe(12);
    for (const v of ['', 'mg', 'abc 5', undefined, true, false, { date: now, time: false }]) expect(toExprNumber(v)).toBeUndefined();
  });

  it('prints at most 2 decimals without trailing zeros', () => {
    expect(formatExprNumber(250.00000000000003)).toBe('250');
    expect(formatExprNumber(0.25)).toBe('0.25');
    expect(formatExprNumber(1 / 3)).toBe('0.33');
    expect(formatExprNumber(1.5)).toBe('1.5');
    expect(formatExprNumber(-0.001)).toBe('0');
  });
});

const peptide: Field[] = [
  { id: 'mg1', label: 'Peptide 1 (mg)', type: 'number' },
  { id: 'mg2', label: 'Peptide 2 (mg)', type: 'text' },
  { id: 'mg3', label: 'Peptide 3 (mg)', type: 'number' },
  { id: 'bac', label: 'BAC water (mL)', type: 'text' },
  { id: 'dose', label: 'Dose (units)', type: 'number', default: 10 },
  { id: 'packed', label: 'Packed', type: 'date' },
];
const MCG = (id: string) => `{=dose / 100 / bac * ${id} * 1000|fixed:0|suf: mcg}`;

describe('{=…} placeholders', () => {
  it('parses as an expr segment and counts its ids as used', () => {
    expect(parsePlaceholders('x {=a * 2|fixed:1} y')).toEqual([
      { kind: 'text', text: 'x ' },
      { kind: 'expr', expr: 'a * 2', formatters: [{ name: 'fixed', arg: '1' }], raw: '{=a * 2|fixed:1}' },
      { kind: 'text', text: ' y' },
    ]);
    expect(placeholderNames('{name} {=dose / bac * mg1} {=1 +}')).toEqual(['name', 'dose', 'bac', 'mg1']);
    expect(placeholderNames('{packed|add:{months}m} {=w * 2|pct:{was}}')).toEqual(['packed', 'months', 'w', 'was']);
  });

  it('computes the peptide dose: 5 mg in 2 mL, 10 units → 250 mcg', () => {
    const f = resolveFields(peptide, { mg1: 5, bac: '2', mg2: '10 mg' }, { now });
    expect(f.interpolate(MCG('mg1'))).toBe('250 mcg');
    expect(f.interpolate(MCG('mg2'))).toBe('500 mcg');
    expect(f.interpolate('{=dose / 100 / bac * mg1} mg')).toBe('0.25 mg');
    expect(f.interpolate('{=dose / 100 / bac * mg1 * 1000}')).toBe('250');
  });

  it('uses a decimal comma and leading numbers in text values', () => {
    const f = resolveFields(peptide, { mg1: 5, bac: '2,5 ml' }, { now });
    expect(f.interpolate('{=dose / 100 / bac * mg1 * 1000}')).toBe('200');
  });

  it('defaults to at most 2 decimals; fixed:N sees the exact value', () => {
    const f = resolveFields(peptide, { mg1: 1, bac: '3' }, { now });
    expect(f.interpolate('{=mg1 / bac}')).toBe('0.33');
    expect(f.interpolate('{=mg1 / bac|fixed:4}')).toBe('0.3333');
    expect(f.interpolate('{=mg1 / bac|pre:≈ }')).toBe('≈ 0.33');
    expect(f.interpolate('{=mg1 * 1000|money:$}')).toBe('$1,000.00');
    expect(f.interpolate('{=mg1 - 1|if:yes:no}')).toBe('no');
  });

  it('is empty when a field is empty or not a number, or on division by zero; or/pre/suf treat it as empty', () => {
    const empty = resolveFields(peptide, { bac: '2' }, { now });
    expect(empty.interpolate(MCG('mg1'))).toBe('');
    expect(empty.interpolate('[{=mg3 * 2|or:—}]')).toBe('[—]');
    expect(empty.interpolate('[{=mg3 * 2|pre:P3 |suf: mg}]')).toBe('[]');
    const text = resolveFields(peptide, { mg1: 5, bac: 'lots' }, { now });
    expect(text.interpolate('[{=dose / bac}]')).toBe('[]');
    const zero = resolveFields(peptide, { mg1: 5, bac: '0' }, { now });
    expect(zero.interpolate('[{=mg1 / bac|or:n/a}]')).toBe('[n/a]');
    expect(zero.interpolate('[{=bac * 3}]')).toBe('[0]');
    const date = resolveFields(peptide, { packed: '2026-01-02' }, { now });
    expect(date.interpolate('[{=packed + 1}]')).toBe('[]');
  });

  it('keeps a bad expression or an unknown id literal, so mistakes show', () => {
    const f = resolveFields(peptide, { mg1: 5 }, { now });
    expect(f.interpolate('{=mg1 +}')).toBe('{=mg1 +}');
    expect(f.interpolate('{=mgg * 2}')).toBe('{=mgg * 2}');
    expect(f.issues.map((i) => i.message)).toContain('{=mg1 +}: expression ends too early');
  });

  it('reads built-in numbers and a parent template field from a component', () => {
    const parent = resolveFields(peptide, { mg1: 4 }, { now, copyIndex: 2, copies: 5 });
    expect(parent.interpolate('{=copy * 10}/{=copies}')).toBe('30/5');
    const params = resolveFields([{ id: 'n', label: 'N', type: 'number', default: 2 }], {}, { now }, parent);
    expect(params.interpolate('{=n * mg1}')).toBe('8');
  });

  it('can be a nested formatter argument', () => {
    const f = resolveFields([{ id: 'p', label: 'P', type: 'number', default: 80 }, { id: 'w', label: 'W', type: 'number', default: 50 }], {}, { now });
    expect(f.interpolate('{p|pct:{=w * 2}}')).toBe('−20%');
  });
});

describe('validation of {=…}', () => {
  const minimal = (text: string, extra: Record<string, unknown> = {}) => ({
    schema: 'p1l-template/1', id: 't', name: 'T', media: { size: '30x50' }, fields: peptide,
    elements: [{ id: 'a', type: 'text', text: 'ok', x: 0, y: 0, w: 10, h: 10 }, { id: 'b', type: 'qr', data: text, x: 0, y: 0, w: 10, h: 10 }],
    ...extra,
  });
  const msgs = (r: { issues: readonly Issue[] }) => r.issues.map((i) => `${i.severity}:${i.path}:${i.message}`);

  it('accepts a valid expression', () => {
    const r = parseTemplate(minimal(MCG('mg1')));
    expect(msgs(r)).toEqual([]);
    expect(r.ok).toBe(true);
  });

  it('errors on a syntax error or an unknown id, with the exact path', () => {
    const r = parseTemplate(minimal('{=dose / (bac * mg1|fixed:0} {=mgg * 2} {=dose|fixedd}'));
    expect(r.ok).toBe(false);
    expect(msgs(r)).toEqual([
      'error:elements[1].data:invalid expression in {=dose / (bac * mg1|fixed:0}: missing ")" before end of expression',
      'error:elements[1].data:unknown field "mgg" in {=mgg * 2}',
      'warning:elements[1].data:unknown formatter "fixedd" in {=dose|fixedd}',
    ]);
  });

  it('warns on dates, booleans and date built-ins', () => {
    const r = parseTemplate(minimal('{=packed + today}'));
    expect(r.ok).toBe(true);
    expect(msgs(r)).toEqual([
      'warning:elements[1].data:"packed" in {=packed + today} is not a number, so the result is always empty',
      'warning:elements[1].data:"today" in {=packed + today} is not a number, so the result is always empty',
    ]);
  });

  it('only warns on unknown ids inside components (they may be template fields)', () => {
    const r = parseComponent({
      schema: 'p1l-component/1', id: 'c', name: 'C', size: { w: 100, h: 40 },
      params: [{ id: 'n', label: 'N', type: 'number' }],
      elements: [{ id: 't', type: 'text', text: '{=n * mg1}', x: 0, y: 0, w: 100, h: 40 }],
    });
    expect(r.ok).toBe(true);
    expect(msgs(r)).toEqual(['warning:elements[0].text:unknown param "mg1" in {=n * mg1}']);
  });
});
