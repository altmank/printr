import { describe, expect, it } from 'vitest';
import { scaleOf, scalePatch } from './typeScale';

describe('type scale', () => {
  it('names the step the selection matches', () => {
    expect(scaleOf([{ fit: 'fill' }], 32)).toBe('hero');
    expect(scaleOf([{ size: 44 }], 32)).toBe('title');
    expect(scaleOf([{}], 32)).toBe('body');
    expect(scaleOf([{ size: 24, fit: 'shrink' }, { size: 24 }], 32)).toBe('small');
    expect(scaleOf([{ size: 18 }, { size: 24 }], 32)).toBeNull();
    expect(scaleOf([{ size: 40 }], 32)).toBeNull();
    expect(scaleOf([{ size: 18, fit: 'fill' }, { size: 18 }], 32)).toBeNull();
    expect(scaleOf([], 32)).toBeNull();
  });
  it('patches size, or fill for Hero', () => {
    expect(scalePatch('hero', [{ size: 32 }])).toEqual({ fit: 'fill' });
    expect(scalePatch('title', [{ size: 32, fit: 'shrink' }])).toEqual({ size: 44 });
    expect(scalePatch('meta', [{ fit: 'fill' }])).toEqual({ size: 18, fit: 'shrink' });
  });
});
