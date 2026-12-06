import { describe, expect, it } from 'vitest';
import { autoModuleCeiling, MIN_MODULE_DOTS, smallestQrDots } from './qrModule';

describe('qrModule', () => {
  it('smallest QR size: 21 modules plus the quiet zone on both sides', () => {
    expect(smallestQrDots(3, 1)).toBe(69);
    expect(smallestQrDots(4, 0)).toBe(84);
  });

  it('auto ceiling: whole-dot module of the smallest QR that fits the shorter side', () => {
    expect(autoModuleCeiling(96, 96, 1)).toBe(4);
    expect(autoModuleCeiling(200, 60, 1)).toBe(2);
    expect(autoModuleCeiling(69, 69, 1)).toBe(MIN_MODULE_DOTS);
  });
});
