import { describe, expect, it } from 'vitest';
import { resolveMedia } from '@p1l/core';
import { checkSpec, DEFAULT_SPEC, PRESETS, specFromMedia, toMedia, type MediaSpec } from './spec';

const custom: MediaSpec = { ...DEFAULT_SPEC, widthMm: 40, lengthMm: 60 };

describe('media spec', () => {
  it('lists REEKON stock as presets', () => {
    expect(PRESETS.map((p) => p.key)).toEqual(['30x50', '50x80']);
  });

  it('writes preset keys or an inline custom size, keeping the margin', () => {
    expect(toMedia(DEFAULT_SPEC, 12)).toEqual({ size: '30x50', margin: 12 });
    expect(toMedia({ ...DEFAULT_SPEC, widthMm: 50, lengthMm: 80 }, undefined)).toEqual({ size: '50x80' });
    expect(toMedia(custom, 8)).toEqual({ widthMm: 40, lengthMm: 60, margin: 8 });
    expect(toMedia({ ...custom, gapMm: 3, orientation: 'landscape' }, undefined)).toEqual({ widthMm: 40, lengthMm: 60, gapMm: 3, orientation: 'landscape' });
  });

  it('resolves to canvas dots for any size', () => {
    expect(resolveMedia(toMedia(DEFAULT_SPEC, 8))).toMatchObject({ width: 384, height: 240 });
    expect(resolveMedia(toMedia({ ...DEFAULT_SPEC, widthMm: 50, lengthMm: 80 }, 8))).toMatchObject({ width: 384, height: 624 });
    expect(resolveMedia(toMedia(custom, 8))).toMatchObject({ width: 320, custom: true });
    const turned = resolveMedia(toMedia({ ...custom, orientation: 'landscape' }, 8));
    expect(turned?.width).toBeGreaterThan(turned?.height ?? Infinity);
  });

  it('round-trips template media', () => {
    expect(specFromMedia({ size: '30x50' })).toMatchObject({ widthMm: 50, lengthMm: 30 });
    expect(specFromMedia(toMedia(custom, 8))).toEqual(custom);
    const odd: MediaSpec = { ...custom, gapMm: 3, orientation: 'landscape' };
    expect(specFromMedia(toMedia(odd, 8))).toEqual(odd);
    expect(specFromMedia({ size: 'nope' })).toEqual(DEFAULT_SPEC);
  });

  it('checks ranges and warns about head width and untested sizes', () => {
    expect(checkSpec({ ...DEFAULT_SPEC, widthMm: 48 }).filter((i) => i.field === 'widthMm')).toEqual([]);
    expect(checkSpec({ ...custom, widthMm: 5 }).some((i) => i.field === 'widthMm' && i.level === 'error')).toBe(true);
    expect(checkSpec({ ...custom, gapMm: 20 }).some((i) => i.field === 'gapMm' && i.level === 'error')).toBe(true);
    expect(checkSpec({ ...custom, widthMm: 54 }).find((i) => i.field === 'widthMm')?.message).toMatch(/48 mm; 6 mm/);
    expect(checkSpec(custom).some((i) => i.level === 'warning' && /not yet tested/.test(i.message))).toBe(true);
  });
});
