/**
 * Shared building blocks of the p1l schemas. Units are always **dots** (8 dots/mm, 203 dpi).
 * See app/core/SCHEMA.md for the human documentation.
 */
import { z } from 'zod';

/** Element, zone and field ids: start with a letter; letters, digits, `_` and `-`. */
export const Id = z
  .string()
  .regex(/^[A-Za-z][A-Za-z0-9_-]*$/, 'ids start with a letter and use only letters, digits, _ and -');

/** Library ids/refs: lower-case path-like, e.g. `pipes/flow-arrow`. */
export const LibraryId = z
  .string()
  .regex(/^[a-z0-9][a-z0-9_-]*(\/[a-z0-9][a-z0-9_-]*)*$/, 'library ids are lower-case words separated by / (e.g. pipes/flow-arrow)');

/** Padding/insets in dots: one value, [vertical, horizontal], or [top, right, bottom, left] (CSS order). */
export const Insets = z.union([
  z.number().min(0),
  z.tuple([z.number().min(0), z.number().min(0)]),
  z.tuple([z.number().min(0), z.number().min(0), z.number().min(0), z.number().min(0)]),
]);
export type Insets = z.infer<typeof Insets>;

/** Where a fixed-size box sits inside its zone (or stack cell). */
export const Anchor = z.enum([
  'top-left', 'top', 'top-right',
  'left', 'center', 'right',
  'bottom-left', 'bottom', 'bottom-right',
]);
export type Anchor = z.infer<typeof Anchor>;

/** Ink colour. The printer is 1-bit: black dots or no dots. White draws "knock-out" on black. */
export const Color = z.enum(['black', 'white']);
export type Color = z.infer<typeof Color>;

/**
 * Fill of a closed shape. Grays are clean ordered (Bayer) patterns, never noise.
 * - `none`, `black`, `white`
 * - `grayNN`: NN = percent ink, 5–95 (e.g. `gray25`, `gray50`)
 * - `hatch` (45° stripes), `hatch-reverse` (−45°), `crosshatch`, `dots`, `stripes-h`, `stripes-v`, `checker`
 * - or an object for tuned patterns: `{ "pattern": "hatch", "width": 6, "gap": 6, "angle": 45 }`
 */
export const FillName = z.union([
  z.enum(['none', 'black', 'white', 'hatch', 'hatch-reverse', 'crosshatch', 'dots', 'stripes-h', 'stripes-v', 'checker']),
  z.string().regex(/^gray([5-9]|[1-8][0-9]|9[0-5])$/, 'gray fills are gray5 … gray95 (percent ink)'),
]);
export const FillPattern = z.strictObject({
  pattern: z.enum(['hatch', 'crosshatch', 'dots', 'stripes', 'checker']),
  /** Ink stripe/dot size in dots. */
  width: z.number().min(1).optional(),
  /** Blank gap between stripes/dots in dots. */
  gap: z.number().min(1).optional(),
  /** Stripe angle in degrees (hatch/stripes). 0 = horizontal stripes. */
  angle: z.number().optional(),
});
export const Fill = z.union([FillName, FillPattern]);
export type Fill = z.infer<typeof Fill>;

/**
 * Stroke dash style. Dash and gap lengths snap to whole dots.
 * A custom array is `[dash, gap, dash, gap, …]` in dots.
 */
export const StrokeStyle = z.union([
  z.enum(['solid', 'dashed', 'dotted', 'double', 'dash-dot']),
  z.array(z.number().min(1)).min(2),
]);
export type StrokeStyle = z.infer<typeof StrokeStyle>;

/** Shared stroke properties for shapes and lines. */
export const strokeProps = {
  /** Stroke width in dots. 0 = no stroke. */
  stroke: z.number().min(0).optional(),
  strokeStyle: StrokeStyle.optional(),
  /** Stroke ink colour (default black). */
  strokeColor: Color.optional(),
  /** Gap between the two lines of a `double` stroke, in dots (default = stroke width). */
  strokeGap: z.number().min(1).optional(),
};

/** Corner radius: dots, `pill` (= half the short side), or per corner [tl, tr, br, bl]. */
export const Radius = z.union([
  z.number().min(0),
  z.literal('pill'),
  z.tuple([z.number().min(0), z.number().min(0), z.number().min(0), z.number().min(0)]),
]);
export type Radius = z.infer<typeof Radius>;

/** Bundled font family ids. The list is open (validated against the font registry as a warning). */
export const FontId = z.string().regex(/^[a-z0-9-]+$/, 'font ids are lower-case, e.g. inter, barlow-condensed');

/** Text weight: 100–900, or a name. */
export const FontWeight = z.union([
  z.number().int().min(100).max(900),
  z.enum(['thin', 'light', 'regular', 'medium', 'semibold', 'bold', 'extrabold', 'black']),
]);
export type FontWeight = z.infer<typeof FontWeight>;

export const FONT_WEIGHT_NAMES: Record<Exclude<FontWeight, number>, number> = {
  thin: 100, light: 300, regular: 400, medium: 500, semibold: 600, bold: 700, extrabold: 800, black: 900,
};

/** Optional metadata on templates, components, layouts. */
export const Meta = z.strictObject({
  version: z.string().optional(),
  author: z.string().optional(),
  license: z.string().optional(),
  created: z.string().optional(),
  updated: z.string().optional(),
});
export type Meta = z.infer<typeof Meta>;
