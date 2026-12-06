import { describe, expect, it } from 'vitest';
import { resolveFields } from '../../src/fields/resolve.ts';
import { parsePlaceholders } from '../../src/fields/placeholders.ts';
import { addToDate, formatDate } from '../../src/fields/dates.ts';
import type { Field } from '../../src/schema/fields.ts';

const now = new Date(2026, 11, 5, 14, 7, 9); // 5 Dec 2026 14:07:09 local

const fields: Field[] = [
  { id: 'name', label: 'Name', type: 'text', default: 'olive oil' },
  { id: 'note', label: 'Note', type: 'text' },
  { id: 'qty', label: 'Qty', type: 'number', default: 12 },
  { id: 'price', label: 'Price', type: 'number' },
  { id: 'packed', label: 'Packed', type: 'date', default: '2026-01-31' },
  { id: 'serial', label: 'Serial', type: 'counter', start: 7, pad: 4 },
  { id: 'n', label: 'N', type: 'counter', step: 5 },
  { id: 'organic', label: 'Organic', type: 'boolean' },
  { id: 'kind', label: 'Kind', type: 'choice', options: ['A', 'B'], default: 'A' },
];

const r = (values = {}, opts = {}) => resolveFields(fields, values, { now, ...opts });

describe('placeholders', () => {
  it('parses refs, formatters, escapes and literal braces', () => {
    expect(parsePlaceholders('a {{b}} {c|date:HH:mm|pre:x\\|y} {not a ref}')).toEqual([
      { kind: 'text', text: 'a {b} ' },
      { kind: 'ref', name: 'c', formatters: [{ name: 'date', arg: 'HH:mm' }, { name: 'pre', arg: 'x|y' }], raw: '{c|date:HH:mm|pre:x\\|y}' },
      { kind: 'text', text: ' {not a ref}' },
    ]);
  });
});

describe('resolveFields', () => {
  it('fills defaults and values', () => {
    expect(r().interpolate('{name} x{qty}')).toBe('olive oil x12');
    expect(r({ name: 'Rice' }).interpolate('{name|upper}')).toBe('RICE');
  });
  it('keeps unknown names literal', () => {
    expect(r().interpolate('{typo} ok')).toBe('{typo} ok');
  });
  it('text formatters', () => {
    const f = r({ name: '  sea SALT flakes ' });
    expect(f.interpolate('{name|trim|title}')).toBe('Sea Salt Flakes');
    expect(f.interpolate('{name|trim|lower}')).toBe('sea salt flakes');
    expect(f.interpolate('{name|trim|truncate:8}')).toBe('sea SAL…');
  });
  it('or / pre / suf only act on empty / non-empty', () => {
    expect(r().interpolate('{note|or:—}')).toBe('—');
    expect(r({ note: 'x' }).interpolate('{note|or:—}')).toBe('x');
    expect(r().interpolate('[{note|pre:Batch }]')).toBe('[]');
    expect(r({ note: '42' }).interpolate('{note|pre:Batch |suf: pcs}')).toBe('Batch 42 pcs');
  });
  it('numbers: fixed, money, pad', () => {
    expect(r({ price: 1234.5 }).interpolate('{price|money:$}')).toBe('$1,234.50');
    expect(r({ price: '3.14159' }).interpolate('{price|fixed:2}')).toBe('3.14');
    expect(r().interpolate('{qty|pad:4}')).toBe('0012');
    expect(r().interpolate('{price|money:$|or:n/a}')).toBe('n/a');
  });
  it('dates: default format, date:, bare pattern, add', () => {
    expect(r().interpolate('{packed}')).toBe('31 Jan 2026');
    expect(r().interpolate('{packed|date:DD/MM/YY}')).toBe('31/01/26');
    expect(r().interpolate('{packed|MMM YYYY}')).toBe('Jan 2026');
    expect(r().interpolate('{packed|add:1m|date:YYYY-MM-DD}')).toBe('2026-02-28');
    expect(r().interpolate('{today|add:30d|date:DD MMM YY}')).toBe('04 Jan 27');
    expect(r().interpolate('{today|date:dddd Do}')).toBe('Saturday 5th');
    expect(r().interpolate('{now|date:HH:mm}')).toBe('14:07');
    expect(r().interpolate('{time}')).toBe('14:07');
    expect(r({ packed: 'today' }).interpolate('{packed}')).toBe('5 Dec 2026');
  });
  it('counters advance per copy and pad', () => {
    expect(r().interpolate('{serial}')).toBe('0007');
    expect(r({}, { copyIndex: 2 }).interpolate('{serial} {n} {copy}/{copies}')).toBe('0009 11 3/1');
    expect(r({ serial: 99 }, { copyIndex: 1, copies: 3 }).interpolate('{serial}/{copies}')).toBe('0100/3');
  });
  it('booleans and if', () => {
    expect(r().interpolate('{organic|if:ORGANIC:std}')).toBe('std');
    expect(r({ organic: true }).interpolate('{organic|if:ORGANIC}')).toBe('ORGANIC');
    expect(r({ organic: 'true' }).isVisible('organic')).toBe(true);
  });
  it('visibleIf', () => {
    const f = r();
    expect(f.isVisible('note')).toBe(false);
    expect(f.isVisible('!note')).toBe(true);
    expect(f.isVisible('qty')).toBe(true);
    expect(f.isVisible(undefined)).toBe(true);
  });
  it('reports missing required fields and formatter issues', () => {
    const f = resolveFields([{ id: 'a', label: 'A', type: 'text', required: true }], {}, { now });
    expect(f.missing).toEqual(['a']);
    f.interpolate('{a|bogus}');
    expect(f.issues[0]!.message).toMatch(/unknown formatter/);
  });
  it('component params interpolate parent fields', () => {
    const parent = r({ name: 'Flour' });
    const params = resolveFields([{ id: 'title', label: 'T', type: 'text' }], { title: '{name|upper}!' }, { now }, parent);
    expect(params.interpolate('<{title}> {qty}')).toBe('<FLOUR!> 12');
  });
});

describe('dates', () => {
  it('clamps month adds and supports negatives', () => {
    expect(formatDate(addToDate(new Date(2024, 0, 31), '1m')!, 'YYYY-MM-DD')).toBe('2024-02-29');
    expect(formatDate(addToDate(new Date(2024, 2, 1), '-1d')!, 'YYYY-MM-DD')).toBe('2024-02-29');
    expect(formatDate(addToDate(new Date(2024, 1, 29), '1y')!, 'YYYY-MM-DD')).toBe('2025-02-28');
    expect(addToDate(new Date(), 'soon')).toBeNull();
  });
  it('formats literals and 12h time', () => {
    expect(formatDate(new Date(2026, 0, 2, 0, 5), '[Best before] D MMMM, h:mm a')).toBe('Best before 2 January, 12:05 am');
  });
});

describe('nested refs in formatter args', () => {
  const fs: Field[] = [
    { id: 'packed', label: 'Packed', type: 'date', default: '2026-01-15' },
    { id: 'months', label: 'Months', type: 'number', default: 6 },
    { id: 'sym', label: 'Sym', type: 'text', default: '€' },
  ];
  it('interpolates {field} inside args', () => {
    const f = resolveFields(fs, {}, { now });
    expect(f.interpolate('{packed|add:{months}m|D MMM YY}')).toBe('15 Jul 26');
    expect(f.interpolate('{months|money:{sym}}')).toBe('€6.00');
    expect(f.interpolate('{packed|add:{nope}m}')).toBe('15 Jan 2026');
    expect(f.issues.some((i) => /add needs/.test(i.message))).toBe(true);
  });
});

describe('visibleIf expressions and counter affixes', () => {
  const fs: Field[] = [
    { id: 'room', label: 'Room', type: 'choice', options: ['KITCHEN', 'BATH'], default: 'KITCHEN' },
    { id: 'a', label: 'A', type: 'boolean', default: false },
    { id: 'b', label: 'B', type: 'boolean', default: true },
    { id: 'n', label: 'N', type: 'counter', start: 42, pad: 5, prefix: 'WS-' },
  ];
  const f = resolveFields(fs, {}, { now, copyIndex: 1 });
  it('compares, negates and combines', () => {
    expect(f.isVisible('room=KITCHEN')).toBe(true);
    expect(f.isVisible('room!=KITCHEN')).toBe(false);
    expect(f.isVisible('a|b')).toBe(true);
    expect(f.isVisible('!a&!b')).toBe(false);
    expect(f.isVisible('a&b|room=KITCHEN')).toBe(true);
    expect(f.isVisible('b=true')).toBe(true);
  });
  it('counter prefix', () => {
    expect(f.interpolate('{n}')).toBe('WS-00043');
  });
});

describe('numeric visibleIf and empty optional values', () => {
  const fields: Field[] = [
    { id: 'heat', label: 'Heat', type: 'number', default: 2 },
    { id: 'best', label: 'Best before', type: 'date', default: 'today' },
    { id: 'qty', label: 'Qty', type: 'number', required: true },
  ];

  it('compares numbers with < <= > >=', () => {
    const r = resolveFields(fields, { heat: 3, qty: 1 });
    expect(r.isVisible('heat>=3')).toBe(true);
    expect(r.isVisible('heat>3')).toBe(false);
    expect(r.isVisible('heat<=3&heat>2')).toBe(true);
    expect(r.isVisible('heat<3|heat>4')).toBe(false);
    expect(r.isVisible('heat>=1.5')).toBe(true);
  });

  it('treats an empty or non-numeric value as false for numeric comparisons', () => {
    const r = resolveFields(fields, { heat: '', qty: 1 });
    expect(r.isVisible('heat>=0')).toBe(false);
    expect(r.isVisible('heat<100')).toBe(false);
    expect(r.isVisible('!heat')).toBe(true);
  });

  it('rejects a numeric comparison against text', async () => {
    const { parseVisibleIf } = await import('../../src/fields/visible.ts');
    expect(parseVisibleIf('heat>=hot')).toBeUndefined();
    expect(parseVisibleIf('heat>=-2')).toEqual([[{ name: 'heat', op: 'ge', value: '-2' }]]);
  });

  it('uses defaults for absent values but keeps explicit "" empty', () => {
    const now = new Date(2026, 11, 5);
    const absent = resolveFields(fields, { qty: 1 }, { now });
    expect(absent.values.heat).toBe(2);
    expect(absent.interpolate('{best|D MMM}')).toBe('5 Dec');
    const blank = resolveFields(fields, { heat: '', best: '', qty: '' }, { now });
    expect(blank.values.heat).toBe('');
    expect(blank.interpolate('{heat|pre:Heat }{best|pre:BB }')).toBe('');
    expect(blank.missing).toEqual(['qty']);
  });
});

describe('pct formatter and boolean params', () => {
  const fields: Field[] = [
    { id: 'price', label: 'Now', type: 'number' },
    { id: 'was', label: 'Was', type: 'number' },
  ];
  it('formats percent change from the reference', () => {
    const r = resolveFields(fields, { price: 7, was: 10 });
    expect(r.interpolate('{price|pct:{was}}')).toBe('−30%');
    expect(r.interpolate('{was|pct:{price}:1}')).toBe('+42.9%');
    expect(r.interpolate('{price|pct:7}')).toBe('0%');
  });
  it('is empty when either side is missing', () => {
    expect(resolveFields(fields, { price: 7 }).interpolate('{price|pct:{was}}')).toBe('');
    expect(resolveFields(fields, { was: 10 }).interpolate('{price|pct:{was}|pre:Save }')).toBe('');
  });
  it('reads booleans passed down as text', () => {
    const flag: Field[] = [{ id: 'on', label: 'On', type: 'boolean' }];
    const parent = resolveFields([{ id: 'organic', label: 'Organic', type: 'boolean' }], { organic: true });
    expect(resolveFields(flag, { on: '{organic}' }, {}, parent).values.on).toBe(true);
    for (const [raw, want] of [['Yes', true], ['', false], ['false', false], ['0', false], ['no', false], ['x', true]] as const) {
      expect(resolveFields(flag, { on: raw }).values.on, raw).toBe(want);
    }
  });
});

describe('map and plural formatters', () => {
  const fs = [
    { id: 'what', label: 'What', type: 'choice', options: ['cables', 'pipes', 'other'] },
    { id: 'days', label: 'Days', type: 'number' },
  ] as const;
  const at = (values: Record<string, unknown>) => resolveFields(fs as never, values as never, { now });

  it('map picks the text for the key, ignoring case as a fallback, with * as default', () => {
    const t = '{what|map:cables=CABLES IN WALL;pipes=PIPES IN WALL;*=SERVICES}';
    expect(at({ what: 'cables' }).interpolate(t)).toBe('CABLES IN WALL');
    expect(at({ what: 'Pipes' }).interpolate(t)).toBe('PIPES IN WALL');
    expect(at({ what: 'other' }).interpolate(t)).toBe('SERVICES');
  });

  it('map without a match or default keeps the value; an empty key matches empty', () => {
    expect(at({ what: 'other' }).interpolate('{what|map:cables=C}')).toBe('other');
    expect(at({ what: '' }).interpolate('{what|map:=none;cables=C}')).toBe('none');
  });

  it('map can produce icon ids (value after the first "=" may contain ":")', () => {
    expect(at({ what: 'pipes' }).interpolate('{what|map:cables=lucide:cable;pipes=mdi:pipe}')).toBe('mdi:pipe');
  });

  it('map with bad syntax reports an issue and keeps the value', () => {
    const f = at({ what: 'cables' });
    expect(f.interpolate('{what|map:cables}')).toBe('cables');
    expect(JSON.stringify(f.issues)).toContain('map needs');
  });

  it('plural picks the form by number and replaces #', () => {
    expect(at({ days: 1 }).interpolate('{days} {days|plural:day:days}')).toBe('1 day');
    expect(at({ days: 3 }).interpolate('{days|plural:# day:# days}')).toBe('3 days');
    expect(at({ days: 0 }).interpolate('{days|plural:# day:# days}')).toBe('0 days');
    expect(at({}).interpolate('{days|plural:day:days}')).toBe('');
  });
});
