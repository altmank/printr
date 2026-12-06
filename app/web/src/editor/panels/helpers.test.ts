import { describe, expect, it } from 'vitest';
import type { Element, Field } from '@p1l/core';
import { autoIdFor, fieldIdError, idFromLabel, isAutoId, optionLabel, optionValue, retypePatch } from './fieldIds';
import { applyLayoutZones, layoutsFor } from './insert/insertHelpers';
import { dropTarget, isWithin, layerName, layerRows } from './layers/layerTree';
import { shared, sharedFlag } from './mixed';
import { appendToken, insertAt, token } from './tokens';
import { dotsLabel, insetNumber, normDeg, toDots, toDotsStep, toMm } from './units';

describe('units', () => {
  it('converts mm and dots at 8 dots/mm', () => {
    expect(toMm(12)).toBe(1.5);
    expect(toDots(1.5)).toBe(12);
    expect(toDots(1.06)).toBe(8);
  });
  it('rounds to a dot step, never below it', () => {
    expect(toDotsStep(3.2, 4)).toBe(24);
    expect(toDotsStep(0, 4)).toBe(4);
  });
  it('labels dots and normalises angles', () => {
    expect(dotsLabel(1)).toBe('1 dot');
    expect(dotsLabel(7.6)).toBe('8 dots');
    expect(normDeg(-90)).toBe(270);
    expect(normDeg(450)).toBe(90);
  });
  it('reads single-number insets, null for per-side', () => {
    expect(insetNumber(undefined)).toBe(0);
    expect(insetNumber(6)).toBe(6);
    expect(insetNumber([1, 2])).toBeNull();
  });
});

describe('mixed values', () => {
  it('returns the shared value or null', () => {
    expect(shared([{ a: 1 }, { a: 1 }], (x) => x.a)).toBe(1);
    expect(shared([{ a: 1 }, { a: 2 }], (x) => x.a)).toBeNull();
    expect(shared([], (x: { a: number }) => x.a)).toBeNull();
  });
  it('flags disagreeing booleans as indeterminate', () => {
    expect(sharedFlag([true, true], (x) => x)).toBe(true);
    expect(sharedFlag([true, false], (x) => x)).toBe('indeterminate');
  });
});

describe('field ids', () => {
  const taken = new Set(['tag', 'location']);
  it('validates against the core id rule and uniqueness', () => {
    expect(fieldIdError('tag', 'tag', taken)).toBeNull();
    expect(fieldIdError('', 'tag', taken)).toMatch(/id/);
    expect(fieldIdError('1abc', 'tag', taken)).toMatch(/letter/);
    expect(fieldIdError('a b', 'tag', taken)).toMatch(/letters, digits/);
    expect(fieldIdError('location', 'tag', taken)).toMatch(/already/);
    expect(fieldIdError('room_2-b', 'tag', taken)).toBeNull();
  });
  it('derives snake_case ids from labels', () => {
    expect(idFromLabel('Tag number')).toBe('tag_number');
    expect(idFromLabel('Best before')).toBe('best_before');
    expect(idFromLabel('  2nd floor room ')).toBe('nd_floor_room');
    expect(idFromLabel('3 Floor')).toBe('floor');
    expect(idFromLabel('Café')).toBe('cafe');
    expect(idFromLabel('!!!')).toBe('');
  });
  it('retypes a field, dropping type-specific keys', () => {
    const f: Field = { id: 'n', type: 'number', label: 'N', min: 1, max: 5, default: 2 };
    expect(retypePatch(f, 'choice')).toEqual({ min: undefined, max: undefined, default: undefined, type: 'choice', options: ['Option 1'] });
    const t: Field = { id: 't', type: 'text', label: 'T', default: 'hi' };
    expect(retypePatch(t, 'multiline')).toEqual({ default: 'hi', type: 'multiline' });
  });
  it('reads choice options in both forms', () => {
    expect(optionValue('a')).toBe('a');
    expect(optionValue({ value: 'b', label: 'Bee' })).toBe('b');
    expect(optionLabel({ value: 'b' })).toBe('b');
    expect(optionLabel({ value: 'b', label: 'Bee' })).toBe('Bee');
  });
});

describe('tokens', () => {
  it('inserts at the caret and replaces a selection', () => {
    expect(insertAt('Room ', 5, 5, token('n'))).toEqual({ text: 'Room {n}', caret: 8 });
    expect(insertAt('Room XX!', 5, 7, '{n}')).toEqual({ text: 'Room {n}!', caret: 8 });
    expect(insertAt('ab', 9, 9, '{n}').text).toBe('ab{n}');
  });
  it('appends with a separating space', () => {
    expect(appendToken('', '{n}')).toBe('{n}');
    expect(appendToken('Room', '{n}')).toBe('Room {n}');
    expect(appendToken('Room\n', '{n}')).toBe('Room\n{n}');
  });
});

describe('layer tree', () => {
  const els: Element[] = [
    { id: 'a', type: 'rect', x: 0, y: 0, w: 1, h: 1 },
    { id: 'g', type: 'group', children: [{ id: 'g1', type: 'rect', x: 0, y: 0, w: 1, h: 1 }, { id: 'g2', type: 'text', text: 'Hello', x: 0, y: 0, w: 1, h: 1 }] },
    { id: 'c', type: 'ellipse', x: 0, y: 0, w: 1, h: 1 },
  ];
  it('lists top-most first and descends into expanded groups', () => {
    expect(layerRows(els, new Set()).map((r) => r.el.id)).toEqual(['c', 'g', 'a']);
    const rows = layerRows(els, new Set(['g']));
    expect(rows.map((r) => `${r.el.id}:${r.depth}`)).toEqual(['c:0', 'g:0', 'g2:1', 'g1:1', 'a:0']);
  });
  it('maps drops to moveLayer indices (dragged element removed first)', () => {
    const rows = layerRows(els, new Set(['g']));
    const row = (id: string) => rows.find((r) => r.el.id === id)!;
    // Drag `a` (index 0) above `c` (index 2): after removing a, c is at 1, so front = 2.
    expect(dropTarget(row('c'), 'before', row('a'))).toEqual({ parentId: null, index: 2 });
    // Drag `c` (index 2) below `a` (index 0): bottom-most.
    expect(dropTarget(row('a'), 'after', row('c'))).toEqual({ parentId: null, index: 0 });
    // Into the group from outside: on top of its children.
    expect(dropTarget(row('g'), 'inside', row('a'))).toEqual({ parentId: 'g', index: 2 });
    // Out of the group, above `a`.
    expect(dropTarget(row('a'), 'before', row('g1'))).toEqual({ parentId: null, index: 1 });
  });
  it('detects nesting and names layers', () => {
    const doc = { elements: els };
    expect(isWithin(doc, 'g1', 'g')).toBe(true);
    expect(isWithin(doc, 'g', 'g')).toBe(true);
    expect(isWithin(doc, 'a', 'g')).toBe(false);
    expect(layerName(els[1]!)).toBe('Group');
    expect(layerName({ id: 't', type: 'text', text: '  Hot\n water ', x: 0, y: 0, w: 1, h: 1 })).toBe('Hot water');
  });
});

describe('insert helpers', () => {
  it('merges layout zones by id', () => {
    const merged = applyLayoutZones([{ id: 'header', x: 0 }, { id: 'side', x: 1 }], [{ id: 'header', x: 5 }, { id: 'body', y: 2 }]);
    expect(merged).toEqual([{ id: 'side', x: 1 }, { id: 'header', x: 5 }, { id: 'body', y: 2 }]);
  });
  it('filters layouts by media size', () => {
    const mk = (name: string, size?: string) => ({ schema: 'p1l-layout/1', id: name, name, media: size ? { size } : {}, zones: [{ id: 'z' }] }) as never;
    const m = new Map([['b', mk('B', '30x50')], ['a', mk('A', '50x80')], ['c', mk('C')]]);
    expect(layoutsFor(m, '30x50').map(([id]) => id)).toEqual(['b', 'c']);
    expect(layoutsFor(m, undefined).map(([id]) => id)).toEqual(['a', 'b', 'c']);
  });
});

describe('automatic field ids', () => {
  it('follows the label until the id is set by hand', () => {
    expect(isAutoId({ id: 'field1', label: 'Field 1' })).toBe(true);
    expect(isAutoId({ id: 'tag_number', label: 'Tag number' })).toBe(true);
    expect(isAutoId({ id: 'tag_number_2', label: 'Tag number' })).toBe(true);
    expect(isAutoId({ id: 'tagNumber', label: 'Tag number' })).toBe(true);
    expect(isAutoId({ id: 'asset', label: 'Tag number' })).toBe(false);
    expect(isAutoId({ id: 'tag_numbers', label: 'Tag number' })).toBe(false);
    expect(autoIdFor({ id: 'field1', label: 'Field 1' }, 'Item', new Set(['field1']))).toBe('item');
    expect(autoIdFor({ id: 'field1', label: 'Field 1' }, 'Item', new Set(['field1', 'item']))).toBe('item_2');
    expect(autoIdFor({ id: 'bestBefore', label: 'Best before' }, 'Best before date', new Set(['bestBefore']))).toBe('best_before_date');
    expect(autoIdFor({ id: 'asset', label: 'Tag' }, 'Item', new Set())).toBeUndefined();
    expect(autoIdFor({ id: 'field1', label: 'Field 1' }, '!!!', new Set())).toBeUndefined();
  });
});
