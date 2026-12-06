import { describe, expect, it } from 'vitest';
import { formatCombo, isMacLike, matches, parseCombo, type KeyLike } from './keymap';

const key = (k: string, mods: Partial<Omit<KeyLike, 'key'>> = {}): KeyLike => ({
  key: k,
  code: '',
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  ...mods,
});

describe('keymap', () => {
  it('parses combos, including mod++', () => {
    expect(parseCombo('mod+shift+Z')).toEqual({ mod: true, shift: true, alt: false, key: 'z' });
    expect(parseCombo('mod++')).toEqual({ mod: true, shift: false, alt: false, key: '+' });
  });

  it('mod is Meta on Mac and Ctrl elsewhere', () => {
    expect(matches(['mod+z'], key('z', { metaKey: true }), true)).toBe(true);
    expect(matches(['mod+z'], key('z', { ctrlKey: true }), true)).toBe(false);
    expect(matches(['mod+z'], key('z', { ctrlKey: true }), false)).toBe(true);
    expect(matches(['mod+z'], key('z', { metaKey: true }), false)).toBe(false);
  });

  it('modifiers must match exactly', () => {
    expect(matches(['mod+z'], key('Z', { ctrlKey: true, shiftKey: true }), false)).toBe(false);
    expect(matches(['mod+shift+z'], key('Z', { ctrlKey: true, shiftKey: true }), false)).toBe(true);
    expect(matches(['v'], key('v', { ctrlKey: true }), false)).toBe(false);
    expect(matches(['v'], key('v'), false)).toBe(true);
  });

  it('shifted characters imply Shift', () => {
    expect(matches(['?'], key('?', { shiftKey: true }), false)).toBe(true);
    expect(matches(['mod++'], key('+', { ctrlKey: true, shiftKey: true }), false)).toBe(true);
  });

  it('falls back to the physical key for brackets', () => {
    expect(matches(['mod+shift+]'], key('}', { code: 'BracketRight', ctrlKey: true, shiftKey: true }), false)).toBe(true);
    expect(matches(['mod+]'], key(']', { code: 'BracketRight', metaKey: true }), true)).toBe(true);
  });

  it('formats for Mac and other platforms', () => {
    expect(formatCombo('mod+shift+z', true)).toBe('⇧⌘Z');
    expect(formatCombo('mod+shift+z', false)).toBe('Ctrl+Shift+Z');
  });

  it('detects Apple platforms', () => {
    expect(isMacLike('MacIntel')).toBe(true);
    expect(isMacLike('iPhone')).toBe(true);
    expect(isMacLike('Win32')).toBe(false);
  });
});
