/**
 * Top-level document kinds:
 * - `p1l-template/1`  a printable label (fields + zones + elements)
 * - `p1l-component/1` a reusable block with params, placed in templates by `component` elements
 * - `p1l-layout/1`    a named zone set (layout preset) templates reference by `layout`
 * - `p1l-library/1`   the library index (`library/index.json`)
 */
import { z } from 'zod';
import { Color, FontId, FontWeight, Id, Insets, LibraryId, Meta, StrokeStyle } from './common.ts';
import { ComponentElement, Element, Stack } from './elements.ts';
import { Field, Sample } from './fields.ts';

/** A media size key: a built-in (`30x50`, `50x80`, `40x60`) or one configured in the app. */
export const MediaSize = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]*$/, 'media sizes are keys like 30x50 or 40x60');

export const Media = z.strictObject({
  /**
   * Size key: built-in `30x50` (384×240 dots), `50x80` (384×624), `40x60` (320×480), or one configured in the app.
   * Required unless `widthMm` + `lengthMm` are given.
   */
  size: MediaSize.optional(),
  /** Explicit label width across the head, mm (≤ 48 mm prints fully). Wins over `size` together with `lengthMm`. */
  widthMm: z.number().min(5).max(80).optional(),
  /** Explicit label length along the feed, mm. */
  lengthMm: z.number().min(5).max(300).optional(),
  /** Gap between labels on the liner, mm (informational). */
  gapMm: z.number().min(0).max(20).optional(),
  /** `landscape` turns the design 90° onto the stock (canvas = label length wide). Default `portrait`. */
  orientation: z.enum(['portrait', 'landscape']).optional(),
  /** Safe area inset from the label edge, in dots (default 8 = 1 mm). The designer shows it. */
  margin: Insets.optional(),
  /**
   * Other sizes this template lays out well on (zone-based layouts adapt; absolute coordinates don't move).
   * `any` = every size. Omitted = only its own size.
   */
  supports: z.union([z.literal('any'), z.array(MediaSize)]).optional(),
});
export type Media = z.infer<typeof Media>;

/** A zone coordinate: dots, or a percentage of the canvas (component: of the component) like `"50%"`. */
export const ZoneCoord = z.union([z.number(), z.string().regex(/^-?\d+(\.\d+)?%$/, 'percent coordinates look like "50%"')]);
export type ZoneCoord = z.infer<typeof ZoneCoord>;

export const Zone = z.strictObject({
  id: Id,
  name: z.string().optional(),
  /** Each axis needs two of: start (`x`/`y`), size (`w`/`h`), end inset (`right`/`bottom`). */
  x: ZoneCoord.optional(),
  y: ZoneCoord.optional(),
  w: ZoneCoord.optional(),
  h: ZoneCoord.optional(),
  /** Inset from the canvas's right edge (dots or percent). With `x`, the zone stretches with the canvas. */
  right: ZoneCoord.optional(),
  /** Inset from the canvas's bottom edge (dots or percent). */
  bottom: ZoneCoord.optional(),
  /** Inset of the content box. */
  padding: Insets.optional(),
  /** Children (elements with this zone, in list order) flow as a row/column instead of each filling the zone. */
  stack: Stack.optional(),
});
export type Zone = z.infer<typeof Zone>;
export const ZoneOverride = Zone;
export type ZoneOverride = z.infer<typeof ZoneOverride>;

/** Template-wide defaults, so hand-written elements stay short. */
export const Defaults = z.strictObject({
  font: FontId.optional(),
  weight: FontWeight.optional(),
  /** Default text size in dots. */
  size: z.number().positive().optional(),
  /** Default stroke width in dots for rect/ellipse/shape/line. */
  stroke: z.number().min(0).optional(),
  strokeStyle: StrokeStyle.optional(),
  color: Color.optional(),
});
export type Defaults = z.infer<typeof Defaults>;

const docHeader = {
  /** Editor hint (e.g. a relative path to the JSON Schema); ignored by the engine. */
  $schema: z.string().optional(),
  id: LibraryId,
  name: z.string().min(1),
  description: z.string().optional(),
  tags: z.array(z.string()).optional(),
  category: z.string().optional(),
  meta: Meta.optional(),
};

export const Template = z.strictObject({
  schema: z.literal('p1l-template/1'),
  ...docHeader,
  media: Media,
  /** Layout preset id (`p1l-layout/1`); its zones are merged under `zones` (same id = override). */
  layout: LibraryId.optional(),
  fields: z.array(Field).optional(),
  zones: z.array(ZoneOverride).optional(),
  defaults: Defaults.optional(),
  elements: z.array(Element),
  samples: z.array(Sample).optional(),
});
export type Template = z.infer<typeof Template>;

export const Component = z.strictObject({
  schema: z.literal('p1l-component/1'),
  ...docHeader,
  params: z.array(Field).optional(),
  /** Natural size in dots; the instance's default size. */
  size: z.strictObject({ w: z.number().positive(), h: z.number().positive() }),
  /** Smallest size it may be laid out at. */
  minSize: z.strictObject({ w: z.number().min(0), h: z.number().min(0) }).partial().optional(),
  /**
   * How an instance may resize (default `none`: it keeps its natural size and sits at its anchor).
   * When resized, zones scale with the box and zone-placed elements re-lay out (text refits); absolutely placed
   * elements scale their geometry.
   */
  stretch: z.enum(['none', 'x', 'y', 'both']).optional(),
  zones: z.array(Zone).optional(),
  defaults: Defaults.optional(),
  elements: z.array(ComponentElement),
  samples: z.array(Sample).optional(),
});
export type Component = z.infer<typeof Component>;

export const Layout = z.strictObject({
  schema: z.literal('p1l-layout/1'),
  ...docHeader,
  media: Media,
  zones: z.array(Zone).min(1),
});
export type Layout = z.infer<typeof Layout>;

const indexEntry = {
  id: LibraryId,
  /** Path of the JSON file, relative to the library root. */
  path: z.string(),
  name: z.string(),
  category: z.string().optional(),
  tags: z.array(z.string()).optional(),
  description: z.string().optional(),
  /** Thumbnail path relative to the library root (PNG). */
  thumbnail: z.string().optional(),
  featured: z.boolean().optional(),
  order: z.number().optional(),
};

export const LibraryIndex = z.strictObject({
  $schema: z.string().optional(),
  schema: z.literal('p1l-library/1'),
  name: z.string(),
  categories: z.array(z.strictObject({
    id: Id,
    name: z.string(),
    /** Iconify id, e.g. `lucide:flame`. */
    icon: z.string().optional(),
    description: z.string().optional(),
    order: z.number().optional(),
  })),
  templates: z.array(z.strictObject({ ...indexEntry, media: MediaSize.optional() })),
  components: z.array(z.strictObject(indexEntry)).optional(),
  layouts: z.array(z.strictObject({ ...indexEntry, media: MediaSize.optional() })).optional(),
  assets: z.array(z.strictObject({
    path: z.string(),
    name: z.string().optional(),
    tags: z.array(z.string()).optional(),
    /** SPDX id or "CC-BY-4.0 <author>"; required for anything not made in-house. */
    license: z.string().optional(),
    source: z.string().optional(),
  })).optional(),
});
export type LibraryIndex = z.infer<typeof LibraryIndex>;

export type AnyDocument = Template | Component | Layout | LibraryIndex;
