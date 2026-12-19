import { describe, expect, it, vi } from 'vitest';
import { clearStraySelection } from './straySelection';

const sel = (isCollapsed: boolean, anchorNode: Node | null = null, text = isCollapsed ? '' : 'x') => ({
  isCollapsed,
  anchorNode,
  removeAllRanges: vi.fn(),
  toString: () => text,
});

describe('clearStraySelection', () => {
  it('leaves a caret alone', () => {
    const s = sel(true);
    expect(clearStraySelection(s, null)).toBe(false);
    expect(s.removeAllRanges).not.toHaveBeenCalled();
  });

  it('drops highlighted page text, so the sheet can be dragged', () => {
    const s = sel(false);
    expect(clearStraySelection(s, null)).toBe(true);
    expect(s.removeAllRanges).toHaveBeenCalledOnce();
  });

  it('drops text highlighted inside a field (collapsed, but with text) when the touch is elsewhere', () => {
    const s = sel(true, null, '0.38');
    expect(clearStraySelection(s, null)).toBe(true);
    expect(s.removeAllRanges).toHaveBeenCalledOnce();
  });

  it('copes with no selection at all', () => {
    expect(clearStraySelection(null, null)).toBe(false);
  });
});
