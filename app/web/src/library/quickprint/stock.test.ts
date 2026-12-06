import type { Template } from '@p1l/core';
import { describe, expect, it } from 'vitest';
import type { CustomRoll } from '@/app/settings';
import { NATIVE, stockMedia, stockOptions } from './stock';

const tpl: Template = {
  schema: 'p1l-template/1', id: 'test/t', name: 'T', media: { size: '30x50', supports: ['40x60', '30x50'] }, elements: [],
};
const roll: CustomRoll = { id: 'r1', name: 'Brand X', widthMm: 40, lengthMm: 30, gapMm: 2, orientation: 'landscape' };

describe('stock', () => {
  it('lists the design size, other supported sizes and the user rolls', () => {
    expect(stockOptions(tpl, [roll]).map((o) => o.value)).toEqual([NATIVE, 'size:40x60', 'roll:r1']);
  });

  it('turns supported preset stock to suit the design and keeps a roll as the user set it', () => {
    expect(stockMedia(tpl, 'size:40x60', [])).toEqual({ size: '40x60', orientation: 'landscape' });
    expect(stockMedia(tpl, 'roll:r1', [roll])).toEqual({ widthMm: 40, lengthMm: 30, gapMm: 2, orientation: 'landscape' });
  });

  it('falls back to the design size for the native or a removed roll', () => {
    expect(stockMedia(tpl, NATIVE, [roll])).toBeUndefined();
    expect(stockMedia(tpl, 'roll:gone', [roll])).toBeUndefined();
  });
});
