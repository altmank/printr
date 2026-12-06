import { describe, expect, it } from 'vitest';
import { sizeCaption } from '../panels/inspector/TextSection';
import { overflowOwners } from './Overlay';

describe('render report', () => {
  it('outlines component instances for their children', () => {
    expect(overflowOwners(['inst/title', 'inst/sub', 'title'])).toEqual(['inst', 'title']);
    expect(overflowOwners()).toEqual([]);
  });

  it('mentions the drawn size only when it differs', () => {
    expect(sizeCaption(40, undefined)).toBe('40 dots · about 14 pt');
    expect(sizeCaption(40, 40.2)).toBe('40 dots · about 14 pt');
    expect(sizeCaption(40, 28)).toBe('40 dots · about 14 pt · drawn at 28 dots (10 pt)');
  });
});
