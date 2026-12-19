import { describe, expect, it } from 'vitest';
import { parsePlaceholders, type Template } from '@p1l/core';
import { parseExpr } from '@p1l/core/fields/expr.ts';
import { renameField } from './commands';
import { renameRefs, renameRefsIn, unknownRefs, suggestField } from './fieldRefs';
import { exprTokens, placeholderSpans } from './placeholderSpans';
import { createEditorStore } from './store';
import { fixtureDoc } from './testing';
import { findElement } from './tree';

const SAMPLES = [
  'Tag {tag} at {location|upper}!',
  '{{literal}} {{{x}}} }} {',
  '{ tag } {not a field} {a\\|b} {x|pad:3|map:a=\\|;b=\\}}',
  '{=dose / 100 / bac * mg1 * 1000|fixed:0|suf: mcg}',
  '{ = a-b - c * (d + 2.5) } {=} {=2x} {=a {b}}',
  '{packed|add:{months}m|D MMM YY} {now|pct:{was}:1} {x|or:{=a * 2}}',
  'unclosed {=a * b and {tag',
];

describe('placeholderSpans', () => {
  it('finds exactly the placeholders core parses, at their raw positions', () => {
    for (const s of SAMPLES) {
      const core = parsePlaceholders(s).filter((seg) => seg.kind !== 'text');
      const spans = placeholderSpans(s);
      expect(spans.map((sp) => s.slice(sp.start, sp.end)), s).toEqual(core.map((seg) => seg.raw));
      expect(spans.map((sp) => [sp.kind, sp.head]), s).toEqual(core.map((seg) => (seg.kind === 'ref' ? ['ref', seg.name] : ['expr', seg.kind === 'expr' ? seg.expr : ''])));
    }
  });

  it('marks the head, the expression start and nested refs in arguments', () => {
    const s = 'x {=a * b|add:{m}d} {k}';
    const [e, k] = placeholderSpans(s);
    expect(s.slice(e!.headStart, e!.headEnd)).toBe('=a * b');
    expect(s.slice(e!.exprStart, e!.headEnd)).toBe('a * b');
    expect(e!.nested.map(([a, b]) => s.slice(a, b))).toEqual(['{m}']);
    expect(k).toMatchObject({ kind: 'ref', head: 'k', headExact: true });
    expect(placeholderSpans('{a\\-b}')[0]?.headExact ?? false).toBe(false);
  });
});

describe('exprTokens', () => {
  it('agrees with core on ids and on token errors', () => {
    for (const src of ['dose / 100 / bac * mg1 * 1000', 'a-b - c', '-(x + .5) * y_2', '2x', 'a $ b', '', '(a']) {
      const toks = exprTokens(src);
      const core = parseExpr(src);
      if (core.ok) expect(new Set(toks?.filter((t) => t.t === 'id').map((t) => t.v))).toEqual(new Set(core.refs));
      if (toks === undefined) expect(core.ok).toBe(false);
    }
    expect(exprTokens('a-b - c')?.map((t) => t.v)).toEqual(['a-b', '-', 'c']);
    expect(exprTokens('2x')).toBeUndefined();
  });
});

describe('renameRefs in computed values', () => {
  it('renames whole ids inside expressions, nested refs and arguments', () => {
    expect(renameRefs('{=dose / 100 / bac * mg * 1000|fixed:0}', 'mg', 'mass')).toBe('{=dose / 100 / bac * mass * 1000|fixed:0}');
    expect(renameRefs('{=mg*2+(mg)} {mg}', 'mg', 'mass')).toBe('{=mass*2+(mass)} {mass}');
    expect(renameRefs('{x|or:{=mg * 2}} {now|pct:{mg}:1}', 'mg', 'mass')).toBe('{x|or:{=mass * 2}} {now|pct:{mass}:1}');
  });

  it('never touches longer ids, hyphenated ids, literals or argument text', () => {
    const s = '{=mg1 * mg-2 + mg_x} {{=mg}} {x|suf: mg} {x|map:mg=1}';
    expect(renameRefs(s, 'mg', 'mass')).toBe(s);
    expect(renameRefs('{=a-b - a}', 'a', 'z')).toBe('{=a-b - z}');
  });

  it('keeps the expression readable when the new id has a hyphen', () => {
    const out = renameRefs('{=x -1} {=x*2}', 'x', 'dose-mg');
    expect(out).toBe('{=dose-mg -1} {=dose-mg*2}');
    expect(parsePlaceholders(out).map((seg) => (seg.kind === 'expr' ? parseExpr(seg.expr).ok : true))).toEqual([true, true, true]);
  });

  it('refuses a rename that would change what the label means', () => {
    expect(renameRefs('{=mg * 2}', 'mg', '2bad')).toBe('{=mg * 2}');
    expect(renameRefs('{=mg * 2}', 'mg', 'a b')).toBe('{=mg * 2}');
    expect(renameRefs('{=mg * 2}', 'm-g', 'x')).toBe('{=mg * 2}');
    // An escaped head is not edited in place, so nothing changes rather than half of it.
    expect(renameRefs('{=m\\g * 2} {mg}', 'mg', 'x')).toBe('{=m\\g * 2} {mg}');
  });

  it('leaves invalid expressions as typed where core cannot read them', () => {
    expect(renameRefs('{=mg * 2x}', 'mg', 'mass')).toBe('{=mg * 2x}');
    expect(renameRefs('{=mg *}', 'mg', 'mass')).toBe('{=mass *}');
  });

  it('renames inside every string of an element draft', () => {
    const el = { id: 'c', type: 'component', ref: 'x', params: { line: '{=mg / 2}', nested: { s: '{mg}' } } } as never;
    renameRefsIn(el, 'mg', 'mass');
    expect(el).toMatchObject({ params: { line: '{=mass / 2}', nested: { s: '{mass}' } } });
  });

  it('renameField rewrites computed values with the id', () => {
    const doc: Template = {
      ...fixtureDoc(),
      fields: [{ id: 'mg', type: 'number', label: 'mg' }, { id: 'mg1', type: 'number', label: 'mg1' }],
      elements: [{ id: 't', type: 'text', text: '{=mg * mg1|fixed:1} mg', x: 0, y: 0, w: 100, h: 30 }],
    };
    const st = createEditorStore(doc);
    renameField(st, 'mg', 'mass');
    expect(findElement(st.getState().doc, 't')).toMatchObject({ text: '{=mass * mg1|fixed:1} mg' });
  });
});

describe('unknown refs inside expressions', () => {
  const ids = new Set(['dose', 'bac', 'mg1']);

  it('warns about unknown ids in expressions and fixes them with the likely field', () => {
    const text = '{=dose / 100 / bak * mg1|fixed:0}';
    expect(unknownRefs(text, ids)).toEqual(['bak']);
    const like = suggestField('bak', ids);
    expect(like).toBe('bac');
    const fixed = renameRefs(text, 'bak', like!);
    expect(fixed).toBe('{=dose / 100 / bac * mg1|fixed:0}');
    expect(unknownRefs(fixed, ids)).toEqual([]);
  });

  it('ignores built-ins in expressions', () => {
    expect(unknownRefs('{=copy * 10 + copies}', ids)).toEqual([]);
  });
});
