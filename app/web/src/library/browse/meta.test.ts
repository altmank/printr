import { describe, expect, it } from 'vitest';
import { ago, compactSize } from './meta';

describe('ago', () => {
  const now = new Date(2026, 11, 5, 15, 0).getTime();
  const at = (y: number, mo: number, d: number, h = 12, mi = 0) => new Date(y, mo, d, h, mi).getTime();

  it('says just now, minutes and hours today', () => {
    expect(ago(now - 20_000, now)).toBe('just now');
    expect(ago(now - 5 * 60_000, now)).toBe('5 min ago');
    expect(ago(at(2026, 11, 5, 13, 0), now)).toBe('2 h ago');
  });

  it('switches to days across midnight', () => {
    expect(ago(at(2026, 11, 4, 23, 30), now)).toBe('yesterday');
    expect(ago(at(2026, 11, 2), now)).toBe('3 d ago');
  });

  it('shows a short date after a week, with the year only when it differs', () => {
    expect(ago(at(2026, 10, 12), now)).not.toMatch(/2026/);
    expect(ago(at(2025, 10, 12), now)).toMatch(/2025/);
  });

  it('never goes negative for clock skew', () => {
    expect(ago(now + 60_000, now)).toBe('just now');
  });
});

describe('compactSize', () => {
  it('tightens the multiplication sign', () => {
    expect(compactSize('50 × 30 mm')).toBe('50×30 mm');
  });
});
