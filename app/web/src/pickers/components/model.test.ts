import { describe, expect, it } from 'vitest';
import type { Component } from '@p1l/core';
import { COMPONENT_FIXTURES } from './fixtures';
import { categoriesOf, categoryLabel, categoryOf, fieldDetail, mm, searchComponents, sizeMm, stretchLabel } from './model';

const all = [...COMPONENT_FIXTURES.values()];
const ids = (list: readonly Component[]) => list.map((c) => c.id);
const bare: Component = { schema: 'p1l-component/1', id: 'shelf/bin-label', name: 'Bin label', size: { w: 92, h: 40 }, elements: [] };

describe('categories', () => {
  it('uses category, else the id prefix', () => {
    expect(categoryOf(all[0]!)).toBe('pipes');
    expect(categoryOf(bare)).toBe('shelf');
  });
  it('labels in sentence case', () => {
    expect(categoryLabel('first-aid')).toBe('First aid');
  });
  it('counts and sorts', () => {
    expect(categoriesOf([...all, bare]).map((c) => `${c.label}:${c.count}`)).toEqual([
      'Common:1', 'Electrical:1', 'Food:1', 'Pipes:1', 'Safety:1', 'Shelf:1',
    ]);
  });
});

describe('searchComponents', () => {
  it('returns everything, by name, for an empty query', () => {
    expect(searchComponents(all, '  ', null).map((c) => c.name)).toEqual([
      'Breaker tag', 'Date strip', 'Flow arrow', 'QR with caption', 'Warning triangle',
    ]);
  });
  it('matches name, tags, description and id; every word must match', () => {
    expect(ids(searchComponents(all, 'fuse', null))).toEqual(['electrical/breaker-tag']);
    expect(ids(searchComponents(all, 'manual', null))).toEqual(['common/qr-block']);
    expect(ids(searchComponents(all, 'date-strip', null))).toEqual(['food/date-strip']);
    expect(ids(searchComponents(all, 'hazard sockets', null))).toEqual(['safety/warning-triangle']);
    expect(searchComponents(all, 'zebra', null)).toEqual([]);
  });
  it('ranks name hits above tag and description hits', () => {
    expect(ids(searchComponents(all, 'arrow', null))[0]).toBe('pipes/flow-arrow');
  });
  it('filters by category', () => {
    expect(ids(searchComponents(all, '', 'food'))).toEqual(['food/date-strip']);
    expect(searchComponents(all, 'arrow', 'food')).toEqual([]);
  });
});

describe('formatting', () => {
  it('converts dots to mm', () => {
    expect(mm(336)).toBe('42');
    expect(mm(92)).toBe('11.5');
    expect(sizeMm(bare)).toBe('11.5 × 5 mm');
  });
  it('describes stretch', () => {
    expect(stretchLabel(bare)).toBe('Fixed size');
    expect(stretchLabel(COMPONENT_FIXTURES.get('pipes/flow-arrow')!)).toBe('Stretches to any width');
  });
  it('summarises field defaults and choices', () => {
    const params = COMPONENT_FIXTURES.get('electrical/breaker-tag')!.params!;
    expect(fieldDetail(params[0]!)).toBe('“C12”');
    expect(fieldDetail(params[1]!)).toBe('6 A · 10 A · 16 A (default) · 20 A · 32 A');
    expect(fieldDetail(COMPONENT_FIXTURES.get('food/date-strip')!.params![1]!)).toBe('Today');
  });
});
