/**
 * Keyboard combos as strings: `mod+shift+z`, `delete`, `?`. `mod` is ⌘ on Apple platforms and Ctrl elsewhere.
 * Pure helpers: parse, match a KeyboardEvent-like object, and format for display ("⇧⌘Z" / "Ctrl+Shift+Z").
 */

export interface Combo {
  mod: boolean;
  shift: boolean;
  alt: boolean;
  /** Lower-case `KeyboardEvent.key` (`z`, `]`, `arrowup`, `delete`, `?`). */
  key: string;
}

/** The parts of a KeyboardEvent the matcher reads (lets tests pass plain objects). */
export interface KeyLike {
  key: string;
  code: string;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/** Keys typed with Shift on common layouts: Shift is implied, not required. */
const SHIFTED = new Set(['?', '+', '{', '}', '!', '@', '#', '$', '%', '^', '&', '*', '(', ')', '_', ':', '"', '<', '>', '|', '~']);

/** Physical-key fallback for punctuation and digits, so ⇧⌘] still matches when the layout reports `}`. */
const CODE_KEYS: Record<string, string> = {
  BracketLeft: '[',
  BracketRight: ']',
  Equal: '=',
  Minus: '-',
  Slash: '/',
  NumpadAdd: '+',
  NumpadSubtract: '-',
  Digit0: '0',
  Digit1: '1',
  Numpad0: '0',
  Numpad1: '1',
};

export function parseCombo(spec: string): Combo {
  // `mod++` ends in the `+` key itself.
  const parts = spec.toLowerCase().endsWith('++') ? [...spec.toLowerCase().slice(0, -2).split('+'), '+'] : spec.toLowerCase().split('+');
  const key = parts.pop() ?? '';
  return { mod: parts.includes('mod'), shift: parts.includes('shift'), alt: parts.includes('alt'), key };
}

export function isMacLike(platform: string = typeof navigator === 'undefined' ? '' : navigator.platform || navigator.userAgent): boolean {
  return /mac|iphone|ipad|ipod/i.test(platform);
}

export function matchCombo(c: Combo, e: KeyLike, mac: boolean): boolean {
  const mod = mac ? e.metaKey : e.ctrlKey;
  const other = mac ? e.ctrlKey : e.metaKey;
  if (mod !== c.mod || other || e.altKey !== c.alt) return false;
  const key = e.key.toLowerCase();
  const codeKey = CODE_KEYS[e.code];
  if (key !== c.key && codeKey !== c.key) return false;
  if (SHIFTED.has(c.key)) return true;
  return e.shiftKey === c.shift;
}

export function matches(specs: readonly string[], e: KeyLike, mac: boolean): boolean {
  return specs.some((s) => matchCombo(parseCombo(s), e, mac));
}

const KEY_NAMES: Record<string, string> = {
  arrowup: '↑',
  arrowdown: '↓',
  arrowleft: '←',
  arrowright: '→',
  escape: 'Esc',
  delete: 'Del',
  backspace: '⌫',
  enter: '↵',
  ' ': 'Space',
  '=': '+',
  '-': '−',
};

/** Display parts, e.g. `['⇧', '⌘', 'Z']` on Mac, `['Ctrl', 'Shift', 'Z']` elsewhere. */
export function comboParts(spec: string, mac: boolean): string[] {
  const c = parseCombo(spec);
  const key = KEY_NAMES[c.key] ?? (c.key.length === 1 ? c.key.toUpperCase() : c.key[0]!.toUpperCase() + c.key.slice(1));
  if (mac) return [...(c.alt ? ['⌥'] : []), ...(c.shift ? ['⇧'] : []), ...(c.mod ? ['⌘'] : []), key];
  return [...(c.mod ? ['Ctrl'] : []), ...(c.alt ? ['Alt'] : []), ...(c.shift ? ['Shift'] : []), key];
}

/** One string for tooltips and menus: "⇧⌘Z" / "Ctrl+Shift+Z". */
export function formatCombo(spec: string, mac: boolean): string {
  return comboParts(spec, mac).join(mac ? '' : '+');
}

/** True when keys should go to a text control instead of the designer. */
export function isTypingTarget(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  if (t.isContentEditable) return true;
  if (t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) return true;
  if (t instanceof HTMLInputElement) return !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file'].includes(t.type);
  return false;
}
