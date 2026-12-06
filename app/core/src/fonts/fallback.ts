/**
 * Font fallback without system fonts. Text set in a bundled font draws each character from the first font of its
 * chain that has it: the font itself, then Inter (Latin the font lacks, such as ℃ or Latin Extended-B), then the
 * fallback fonts (emoji, symbols). A character no font of the chain has is replaced before measuring and drawing,
 * so the canvas never reaches for a system font and text renders the same on every machine.
 */
import { COVERAGE } from './coverage.ts';
import { fontFamilyName } from './load.ts';
import { DEFAULT_FONT, FALLBACK_FONTS, fallbackFontInfo } from './registry.ts';

/** Drawn for a character no font of the chain has. Noto Sans Symbols 2 has it, so every chain draws it. */
export const PLACEHOLDER = '\u25A1'; // □

const NONE: readonly number[] = [];

/** Ids of the fonts that draw text set in font `id` (a resolved bundled font id), in order. */
function fontChain(id: string): readonly string[] {
  return [id, ...(id === DEFAULT_FONT ? [] : [DEFAULT_FONT]), ...FALLBACK_FONTS.map((f) => f.id)];
}

/** Whether the font has a glyph for `cp` (binary search over its inclusive ranges). */
function covers(id: string, cp: number): boolean {
  const r = COVERAGE[id] ?? NONE;
  let [lo, hi] = [0, r.length / 2 - 1];
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cp < r[2 * mid]!) hi = mid - 1;
    else if (cp > r[2 * mid + 1]!) lo = mid + 1;
    else return true;
  }
  return false;
}

/** The font of `id`'s chain that draws code point `cp`, or `undefined` when none has it. */
export function fontFor(cp: number, id: string): string | undefined {
  return fontChain(id).find((f) => covers(f, cp));
}

/** Emoji presentation selectors (VS15, VS16). */
const PRESENTATION = /[\uFE0E\uFE0F]/g;
const IGNORABLE = /^\p{Default_Ignorable_Code_Point}$/u;

/**
 * `text` as the bundled fonts draw it in font `id`:
 * - NFC, so "e" + U+0301 is the one character "é" the fonts have;
 * - emoji presentation selectors dropped: print is monochrome, and canvases send a U+FE0F sequence to a system
 *   colour emoji font whatever the font list says. Noto Emoji's sequences don't use them;
 * - each character no font of the chain has becomes PLACEHOLDER, or is dropped when it is default-ignorable
 *   (invisible anyway: zero-width space, soft hyphen, …). Joiners, skin tones, tags and regional indicators are in
 *   Noto Emoji, so its sequences (👩‍💻, 👍🏽, flags) still form.
 */
export function coverText(text: string, id: string): string {
  let out = '';
  for (const c of text.normalize('NFC').replace(PRESENTATION, '')) {
    if (fontFor(c.codePointAt(0)!, id) !== undefined) out += c;
    else if (!IGNORABLE.test(c)) out += PLACEHOLDER;
  }
  return out;
}

/** Ids of the chain fonts that draw `text` (output of `coverText`) in font `id`. */
export function fontsUsed(text: string, id: string): Set<string> {
  const used = new Set<string>();
  for (const c of text) {
    const f = fontFor(c.codePointAt(0)!, id);
    if (f) used.add(f);
  }
  return used;
}

/**
 * CSS font-family list for text in font `id` at `weight`, in chain order. `family` names a text font's face at a
 * weight (`DrawEnv.fontFamily`); a fallback font has one face.
 */
export function fontStack(id: string, weight: number, family: (id: string, weight: number) => string): string {
  return fontChain(id).map((c) => {
    const fb = fallbackFontInfo(c);
    return `"${fb ? fontFamilyName(fb.id, fb.weight) : family(c, weight)}"`;
  }).join(', ');
}
