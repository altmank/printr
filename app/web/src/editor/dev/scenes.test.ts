import { describe, expect, it } from 'vitest';
import { parseTemplate } from '@p1l/core';
import { boxesDoc, elementsDoc, zonesDoc } from './scenes';

describe('showcase scenes', () => {
  it.each([['boxes', boxesDoc], ['elements', elementsDoc], ['zones', zonesDoc]])('%s is a valid template', (_, make) => {
    const r = parseTemplate(make());
    expect(r.issues.filter((i) => i.severity === 'error')).toEqual([]);
  });
});
