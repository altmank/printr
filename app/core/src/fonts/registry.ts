/**
 * Bundled fonts (OFL-1.1, Roboto Slab Apache-2.0). Files: app/core/assets/fonts/${id}-${weight}.woff2 (browser and Node);
 * this registry is the stable list the schema and the designer use. After changing a font file, run
 * `pnpm gen:coverage` (src/fonts/coverage.ts: which characters each font has).
 */
export interface FontInfo {
  /** Schema id used in `font`. */
  readonly id: string;
  /** Display name. */
  readonly name: string;
  readonly category: 'sans' | 'condensed' | 'display' | 'mono' | 'slab' | 'rounded';
  /** Weights available (others snap to the nearest). */
  readonly weights: readonly number[];
  readonly italic: boolean;
  readonly license: 'OFL-1.1' | 'Apache-2.0';
  /** One-line "use it for" hint for the designer's font menu. */
  readonly hint: string;
}

export const FONTS: readonly FontInfo[] = [
  { id: 'inter', name: 'Inter', category: 'sans', weights: [400, 500, 600, 700, 800, 900], italic: false, license: 'OFL-1.1', hint: 'Clean workhorse sans. The default.' },
  { id: 'barlow-condensed', name: 'Barlow Condensed', category: 'condensed', weights: [500, 600, 700, 800], italic: false, license: 'OFL-1.1', hint: 'Narrow, for dense labels and long names.' },
  { id: 'oswald', name: 'Oswald', category: 'condensed', weights: [400, 500, 600, 700], italic: false, license: 'OFL-1.1', hint: 'Tall condensed display caps.' },
  { id: 'archivo-black', name: 'Archivo Black', category: 'display', weights: [900], italic: false, license: 'OFL-1.1', hint: 'Heavy display face for big codes.' },
  { id: 'jetbrains-mono', name: 'JetBrains Mono', category: 'mono', weights: [500, 700, 800], italic: false, license: 'OFL-1.1', hint: 'Monospace for IDs, serials, part numbers.' },
  { id: 'roboto-slab', name: 'Roboto Slab', category: 'slab', weights: [400, 600, 700, 800], italic: false, license: 'Apache-2.0', hint: 'Friendly slab for pantry and garden.' },
  { id: 'nunito', name: 'Nunito', category: 'rounded', weights: [400, 600, 700, 800, 900], italic: false, license: 'OFL-1.1', hint: 'Rounded and soft, for home and kids.' },
];

export const DEFAULT_FONT = 'inter';

/**
 * Fallback fonts, in order: text draws a character its own font lacks from the first of these that has it (emoji,
 * symbols, dingbats, arrows), never from a system font. Not user-pickable, so not in `FONTS`; one weight each.
 */
export interface FallbackFontInfo {
  readonly id: string;
  readonly name: string;
  readonly weight: number;
  readonly license: 'OFL-1.1';
}

export const FALLBACK_FONTS: readonly FallbackFontInfo[] = [
  { id: 'noto-emoji', name: 'Noto Emoji', weight: 400, license: 'OFL-1.1' },
  { id: 'noto-symbols2', name: 'Noto Sans Symbols 2', weight: 400, license: 'OFL-1.1' },
  { id: 'noto-symbols', name: 'Noto Sans Symbols', weight: 400, license: 'OFL-1.1' },
];

export function listFonts(): readonly FontInfo[] {
  return FONTS;
}

export function fontInfo(id: string): FontInfo | undefined {
  return FONTS.find((f) => f.id === id);
}

export function fallbackFontInfo(id: string | undefined): FallbackFontInfo | undefined {
  return FALLBACK_FONTS.find((f) => f.id === id);
}

/** Nearest available weight of a font. */
export function nearestWeight(font: FontInfo, weight: number): number {
  return font.weights.reduce((best, w) => (Math.abs(w - weight) < Math.abs(best - weight) ? w : best), font.weights[0]!);
}
