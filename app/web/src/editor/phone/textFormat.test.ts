import { describe, expect, it } from 'vitest';
import { isBold, MAX_TEXT_SIZE, MIN_TEXT_SIZE, stepSize } from './textFormat';

describe('text format', () => {
  it('semibold and up is bold', () => {
    expect(isBold(undefined)).toBe(false);
    expect(isBold('regular')).toBe(false);
    expect(isBold('semibold')).toBe(true);
    expect(isBold(700)).toBe(true);
  });

  it('steps sizes on a 4-dot grid and clamps', () => {
    expect(stepSize(undefined, 1)).toBe(36);
    expect(stepSize(30, 1)).toBe(32);
    expect(stepSize(30, -1)).toBe(28);
    expect(stepSize(MIN_TEXT_SIZE, -1)).toBe(MIN_TEXT_SIZE);
    expect(stepSize(MAX_TEXT_SIZE, 1)).toBe(MAX_TEXT_SIZE);
  });
});
