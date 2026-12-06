import { describe, expect, it } from 'vitest';
import type { Template } from '@p1l/core';
import { fitGroupsIn, newFitGroup } from './fitGroups';

const doc: Template = {
  schema: 'p1l-template/1',
  id: 'my/t',
  name: 't',
  media: { size: '30x50' },
  elements: [
    { id: 'a', type: 'text', text: 'HALL', fitGroup: 'Size 1' },
    { id: 'g', type: 'group', x: 0, y: 0, children: [{ id: 'b', type: 'text', text: 'PORCH', fitGroup: 'Size 1' }] },
    { id: 'c', type: 'text', text: 'x', fitGroup: 'cols' },
    { id: 'd', type: 'text', text: 'free' },
  ],
};

describe('fit groups', () => {
  it('counts members, including texts inside groups', () => {
    expect([...fitGroupsIn(doc)]).toEqual([['Size 1', 2], ['cols', 1]]);
  });
  it('names a new group with the first free number', () => {
    expect(newFitGroup(fitGroupsIn(doc))).toBe('Size 2');
    expect(newFitGroup(new Map())).toBe('Size 1');
  });
});
