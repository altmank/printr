import { describe, expect, it } from 'vitest';
import { exprAt, insertField } from './tokens';

/** Insert at the `|` marker (a caret) or between two markers (a selection). */
const at = (marked: string, id: string) => {
  const a = marked.indexOf('^');
  const b = marked.lastIndexOf('^');
  const text = marked.replaceAll('^', '');
  const r = insertField(text, a, a === b ? a : b - 1, id);
  return r.text.slice(0, r.caret) + '^' + r.text.slice(r.caret);
};

describe('insertField', () => {
  it('inserts {id} in plain text and in formatter arguments', () => {
    expect(at('Dose ^', 'mg')).toBe('Dose {mg}^');
    expect(at('{a} ^{b}', 'mg')).toBe('{a} {mg}^{b}');
    expect(at('{=a * 2|suf:^}', 'mg')).toBe('{=a * 2|suf:{mg}^}');
    expect(at('{{=a ^}}', 'mg')).toBe('{{=a {mg}^}}');
  });

  it('inserts the bare id inside {=…}, spaced from its neighbours', () => {
    expect(at('{=^}', 'mg')).toBe('{=mg^}');
    expect(at('{=dose * ^}', 'mg')).toBe('{=dose * mg^}');
    expect(at('{=dose *^}', 'mg')).toBe('{=dose * mg^}');
    expect(at('{=dose-^|fixed:0}', 'mg')).toBe('{=dose- mg^|fixed:0}');
    expect(at('{=(^)}', 'mg')).toBe('{=(mg^)}');
    expect(at('{=^* 2}', 'mg')).toBe('{=mg^ * 2}');
  });

  it('replaces a selection inside an expression', () => {
    expect(at('{=^dose^ * 2}', 'mg')).toBe('{=mg^ * 2}');
    expect(at('{=a * ^2}^', 'mg')).toBe('{=a * {mg}^');
  });

  it('treats an unclosed {= being typed as an expression', () => {
    expect(at('Total {=dose * ^', 'mg')).toBe('Total {=dose * mg^');
    expect(at('Total {{=dose * ^', 'mg')).toBe('Total {{=dose * {mg}^');
  });

  it('exprAt spans the expression only', () => {
    const s = '{=a + b|fixed:1}';
    expect(exprAt(s, 2, 2)).toEqual([2, 7]);
    expect(exprAt(s, 7, 7)).toEqual([2, 7]);
    expect(exprAt(s, 9, 9)).toBeUndefined();
    expect(exprAt(s, 0, 0)).toBeUndefined();
  });
});
