/**
 * Elements: the things drawn on a label. One flat list per template, plus `group` (children) and `component`
 * (a library component instance). Every element has a stable `id`.
 *
 * Placement (every element except `line`):
 * - Absolute: `x`, `y`, `w`, `h` in dots from the label's top-left (or from the parent group's top-left).
 * - In a zone: `zone: "body"`. With no `w`/`h` the element fills the zone's content box; with `w`/`h` it sits at
 *   `anchor` (default `center`); `x`/`y` then nudge it.
 * - In a stack (a zone or group with `stack`): siblings flow in order; hidden/empty ones collapse.
 */
import { z } from 'zod';
import {
  Anchor, Color, Fill, FontId, FontWeight, Id, Insets, LibraryId, Radius, strokeProps,
} from './common.ts';

/** Auto-layout for a zone or group: children flow in a row or column. */
export const Stack = z.strictObject({
  direction: z.enum(['column', 'row']),
  /** Space between children, in dots. */
  gap: z.number().min(0).optional(),
  /** Cross-axis alignment of children (default `stretch`). */
  align: z.enum(['start', 'center', 'end', 'stretch']).optional(),
  /** Main-axis distribution (default `start`). */
  justify: z.enum(['start', 'center', 'end', 'space-between', 'space-evenly']).optional(),
});
export type Stack = z.infer<typeof Stack>;

/** Properties every element has. */
const elementBase = {
  id: Id,
  /** Display name in the layers panel. */
  name: z.string().optional(),
  locked: z.boolean().optional(),
  /** Hidden in the designer and on paper. */
  hidden: z.boolean().optional(),
  /**
   * Draw only when true: `note` (non-empty / true), `!note`, `room=KITCHEN`, `room!=KITCHEN`, `heat>=3` (`<` `<=` `>` `>=`
   * compare numbers), joined with `&` (all) and `|` (any). Works with component params too. In a stack, a hidden element collapses.
   */
  visibleIf: z.string().min(1).optional(),
};

/** Box placement (all elements but `line`). */
const boxProps = {
  x: z.number().optional(),
  y: z.number().optional(),
  w: z.number().min(0).optional(),
  h: z.number().min(0).optional(),
  /** Place inside this zone instead of label coordinates. */
  zone: Id.optional(),
  /** Position of a fixed-size box inside its zone/stack cell (default `center`). */
  anchor: Anchor.optional(),
  /**
   * Clockwise degrees about the box centre. 0/90/180/270 are exact; for 90/270 the content is laid out in the
   * box with width and height swapped, so it fills the same footprint. Other angles are allowed (free rotation).
   */
  rotation: z.number().optional(),
  /** In a stack: share of the leftover main-axis space (like CSS flex-grow). */
  grow: z.number().min(0).optional(),
};

const base = { ...elementBase, ...boxProps };

export const TextElement = z.strictObject({
  ...base,
  type: z.literal('text'),
  /** Content. Placeholders `{field|fmt}` allowed; `\n` breaks lines. */
  text: z.string(),
  font: FontId.optional(),
  /** Font size in dots (em height). Default 32 (4 mm). With `fit`, the start/max size. */
  size: z.number().positive().optional(),
  weight: FontWeight.optional(),
  italic: z.boolean().optional(),
  underline: z.boolean().optional(),
  strike: z.boolean().optional(),
  align: z.enum(['left', 'center', 'right', 'justify']).optional(),
  valign: z.enum(['top', 'middle', 'bottom']).optional(),
  /**
   * Size to the box: `none` (use `size`), `shrink` (down from `size` until it fits), `grow` (up from `size`),
   * `fill` (largest size that fits). Default `none`.
   */
  fit: z.enum(['none', 'shrink', 'grow', 'fill']).optional(),
  /** Wrap at word boundaries to the box width (default false: only `\n` breaks). */
  wrap: z.boolean().optional(),
  /** Floor and ceiling for fitted sizes, in dots. */
  minSize: z.number().positive().optional(),
  maxSize: z.number().positive().optional(),
  maxLines: z.number().int().min(1).optional(),
  /**
   * Texts with the same `fitGroup` print at one size: the smallest size any of them fits at. For columns or rows
   * that should match (HALL / LANDING / PORCH). Scoped to the template or to one component instance.
   */
  fitGroup: z.string().min(1).optional(),
  /** End clipped text with "…" instead of cutting it. */
  ellipsis: z.boolean().optional(),
  /** Line height as a multiple of the size (default 1.15). */
  lineHeight: z.number().positive().optional(),
  /** Extra space between letters, in dots (may be negative). */
  letterSpacing: z.number().optional(),
  transform: z.enum(['none', 'upper', 'lower', 'title']).optional(),
  /**
   * Which box to fit and centre: `cap` (optical: cap height to baseline; default) or `em` (full ascent to descent).
   */
  textBox: z.enum(['cap', 'em']).optional(),
  color: Color.optional(),
  /** White text on a black box (the box is the element box, with `radius`). */
  invert: z.boolean().optional(),
  /** Corner radius of the `invert` background. */
  radius: Radius.optional(),
  /** Inner padding between the box edge and the text. */
  padding: Insets.optional(),
  /** `**bold**` spans switch to a bolder weight. */
  markup: z.boolean().optional(),
  /** In a stack: collapse when the resolved text is empty. Default true in stacks. */
  hideIfEmpty: z.boolean().optional(),
});

export const RectElement = z.strictObject({
  ...base,
  type: z.literal('rect'),
  fill: Fill.optional(),
  ...strokeProps,
  radius: Radius.optional(),
  /** Which sides get the stroke (default all four). */
  sides: z.array(z.enum(['top', 'right', 'bottom', 'left'])).optional(),
});

export const EllipseElement = z.strictObject({
  ...base,
  type: z.literal('ellipse'),
  fill: Fill.optional(),
  ...strokeProps,
  /** `stretch` (default): fill the box. `contain`: a circle of the box's shorter side, placed by `anchor`. */
  fit: z.enum(['stretch', 'contain']).optional(),
});

export const ArrowHead = z.enum(['none', 'arrow', 'open', 'triangle', 'dot', 'bar']);

/** A straight line between two points (label coordinates, or relative to the zone/group origin). */
export const LineElement = z.strictObject({
  ...elementBase,
  type: z.literal('line'),
  x1: z.number(),
  y1: z.number(),
  x2: z.number(),
  y2: z.number(),
  zone: Id.optional(),
  ...strokeProps,
  cap: z.enum(['butt', 'round', 'square']).optional(),
  arrowStart: ArrowHead.optional(),
  arrowEnd: ArrowHead.optional(),
  /** Arrowhead length in dots (default 4 × stroke). */
  arrowSize: z.number().positive().optional(),
});

export const ShapeKind = z.enum([
  'triangle', 'diamond', 'pentagon', 'hexagon', 'octagon', 'star', 'chevron', 'arrow', 'warning',
  'parallelogram', 'trapezoid', 'flag', 'checkbox', 'polygon',
]);

/** Preset shapes fitted to the box. Point them other ways with `rotation`. */
export const ShapeElement = z.strictObject({
  ...base,
  type: z.literal('shape'),
  shape: ShapeKind,
  fill: Fill.optional(),
  ...strokeProps,
  /** Rounds the corners, in dots. */
  radius: z.number().min(0).optional(),
  /** `star`: number of points (default 5). `polygon` without `points`: number of sides. */
  vertices: z.number().int().min(3).optional(),
  /** `star`: inner radius as a fraction of the outer (default 0.5). */
  innerRadius: z.number().min(0.05).max(0.95).optional(),
  /** `arrow`: head length as a fraction of the box width (default 0.4); `chevron`: notch depth fraction. */
  headRatio: z.number().min(0.05).max(0.95).optional(),
  /** `arrow`: shaft thickness as a fraction of the box height (default 0.4). */
  shaftRatio: z.number().min(0.05).max(1).optional(),
  /** `checkbox`: draw the tick. */
  checked: z.boolean().optional(),
  /** `polygon`: custom points as [x, y] fractions of the box (0–1). */
  points: z.array(z.tuple([z.number(), z.number()])).min(3).optional(),
});

export const Dither = z.enum(['threshold', 'floyd-steinberg', 'atkinson', 'ordered']);
export type Dither = z.infer<typeof Dither>;

export const ImageElement = z.strictObject({
  ...base,
  type: z.literal('image'),
  /**
   * A `data:` URI, or a library-relative asset path (e.g. `assets/pictograms/flame.svg`). SVG renders as vectors.
   */
  src: z.string().min(1),
  fit: z.enum(['contain', 'cover', 'stretch']).optional(),
  /** Crop of the source before fitting, as fractions of the source size (0–1). */
  crop: z.strictObject({ x: z.number().min(0).max(1), y: z.number().min(0).max(1), w: z.number().min(0).max(1), h: z.number().min(0).max(1) }).optional(),
  /** Default `atkinson` for photos (crisper on thermal paper than floyd-steinberg); SVG and line art use `threshold`. */
  dither: Dither.optional(),
  /** 0–255; luma below prints black (default 128). */
  threshold: z.number().min(0).max(255).optional(),
  /** −100…100. */
  brightness: z.number().min(-100).max(100).optional(),
  contrast: z.number().min(-100).max(100).optional(),
  invert: z.boolean().optional(),
});

export const IconElement = z.strictObject({
  ...base,
  type: z.literal('icon'),
  /** `set:name` (e.g. `lucide:wrench`), or a placeholder like `{icon}` that resolves to one. */
  icon: z.string().regex(/^([a-z0-9-]+:[a-z0-9-]+|.*\{.+\}.*)$/, 'icons are "set:name", e.g. lucide:wrench, or a {placeholder}'),
  color: Color.optional(),
  /** Stroke width override for stroke icon sets (lucide, tabler), in icon units (their default is 2). */
  strokeWidth: z.number().positive().optional(),
  /** White icon on a black box. */
  invert: z.boolean().optional(),
  radius: Radius.optional(),
  padding: Insets.optional(),
});

export const QrElement = z.strictObject({
  ...base,
  type: z.literal('qr'),
  data: z.string(),
  ecc: z.enum(['L', 'M', 'Q', 'H']).optional(),
  /** Dots per module (integer). Omit to use the largest whole-module size that fits the box. */
  module: z.number().int().min(1).optional(),
  /** Quiet zone in modules (default 1; the label edge is already white). */
  quietZone: z.number().int().min(0).max(4).optional(),
  invert: z.boolean().optional(),
});

export const BarcodeFormat = z.enum(['code128', 'ean13', 'upca', 'code39', 'datamatrix']);

export const BarcodeElement = z.strictObject({
  ...base,
  type: z.literal('barcode'),
  format: BarcodeFormat,
  data: z.string(),
  /** Narrow bar width in dots (integer). Omit to fit the box width with whole-dot bars. */
  module: z.number().int().min(1).optional(),
  /** Human-readable text under the bars. */
  showText: z.boolean().optional(),
  textFont: FontId.optional(),
  textSize: z.number().positive().optional(),
  quietZone: z.number().int().min(0).optional(),
});

/** Parameter values for a component instance: strings may use the template's `{field}` placeholders. */
export const ParamValues = z.record(z.string(), z.union([z.string(), z.number(), z.boolean()]));

export const ComponentInstance = z.strictObject({
  ...base,
  type: z.literal('component'),
  /** Library component id, e.g. `pipes/flow-arrow`. */
  ref: LibraryId,
  params: ParamValues.optional(),
});

/** Explicit recursive types (zod can't infer through the group recursion). */
export type TextElement = z.infer<typeof TextElement>;
export type RectElement = z.infer<typeof RectElement>;
export type EllipseElement = z.infer<typeof EllipseElement>;
export type LineElement = z.infer<typeof LineElement>;
export type ShapeElement = z.infer<typeof ShapeElement>;
export type ImageElement = z.infer<typeof ImageElement>;
export type IconElement = z.infer<typeof IconElement>;
export type QrElement = z.infer<typeof QrElement>;
export type BarcodeElement = z.infer<typeof BarcodeElement>;
export type ComponentInstance = z.infer<typeof ComponentInstance>;
export type ArrowHead = z.infer<typeof ArrowHead>;
export type ShapeKind = z.infer<typeof ShapeKind>;
export type BarcodeFormat = z.infer<typeof BarcodeFormat>;

type GroupBase = z.infer<typeof GroupBaseSchema>;
const GroupBaseSchema = z.strictObject({
  ...base,
  type: z.literal('group'),
  /** Auto-layout for the children. Without it, children are placed absolutely relative to the group's top-left. */
  stack: Stack.optional(),
  /** Inner padding (applies to the stack). */
  padding: Insets.optional(),
});
export interface GroupElement extends GroupBase {
  children: Element[];
}

export type Element =
  | TextElement | RectElement | EllipseElement | LineElement | ShapeElement | ImageElement | IconElement
  | QrElement | BarcodeElement | GroupElement | ComponentInstance;
export type ElementType = Element['type'];

export const GroupElement: z.ZodType<GroupElement> = GroupBaseSchema.extend({
  get children(): z.ZodArray<z.ZodType<Element>> {
    return z.array(Element);
  },
}) as unknown as z.ZodType<GroupElement>;

export const Element: z.ZodType<Element> = z.lazy(() =>
  z.discriminatedUnion('type', [
    TextElement, RectElement, EllipseElement, LineElement, ShapeElement, ImageElement, IconElement,
    QrElement, BarcodeElement, GroupElement as unknown as typeof RectElement, ComponentInstance,
  ]),
).meta({ id: 'Element', description: 'A label element; `type` selects the kind.' }) as z.ZodType<Element>;

/**
 * Inside component files only: `"{param}"` instead of a number for `size`, `stroke`, `radius` and `module`, bound
 * to the instance's parameter values at layout (`bindParamRefs`). Template elements stay plain numbers.
 */
export const ParamRef = z.string().regex(/^\{[^{}]+\}$/, 'a parameter reference looks like "{size}"');
export type ParamRef = z.infer<typeof ParamRef>;
const orRef = <T extends z.ZodType>(t: T) => z.union([t, ParamRef]).optional();
const refStroke = { stroke: orRef(z.number().min(0)) };

export const ComponentTextElement = TextElement.extend({ size: orRef(z.number().positive()), radius: orRef(Radius) });
export const ComponentRectElement = RectElement.extend({ ...refStroke, radius: orRef(Radius) });
export const ComponentEllipseElement = EllipseElement.extend(refStroke);
export const ComponentLineElement = LineElement.extend(refStroke);
export const ComponentShapeElement = ShapeElement.extend({ ...refStroke, radius: orRef(z.number().min(0)) });
export const ComponentIconElement = IconElement.extend({ radius: orRef(Radius) });
export const ComponentQrElement = QrElement.extend({ module: orRef(z.number().int().min(1)) });
export const ComponentBarcodeElement = BarcodeElement.extend({ module: orRef(z.number().int().min(1)) });

export interface ComponentGroupElement extends GroupBase {
  children: ComponentElement[];
}
/** An element inside a component file: an `Element` whose numeric `size`/`stroke`/`radius`/`module` may be a `ParamRef`. */
export type ComponentElement =
  | z.infer<typeof ComponentTextElement> | z.infer<typeof ComponentRectElement> | z.infer<typeof ComponentEllipseElement>
  | z.infer<typeof ComponentLineElement> | z.infer<typeof ComponentShapeElement> | ImageElement
  | z.infer<typeof ComponentIconElement> | z.infer<typeof ComponentQrElement> | z.infer<typeof ComponentBarcodeElement>
  | ComponentGroupElement | ComponentInstance;

export const ComponentGroupElement: z.ZodType<ComponentGroupElement> = GroupBaseSchema.extend({
  get children(): z.ZodArray<z.ZodType<ComponentElement>> {
    return z.array(ComponentElement);
  },
}) as unknown as z.ZodType<ComponentGroupElement>;

export const ComponentElement: z.ZodType<ComponentElement> = z.lazy(() =>
  z.discriminatedUnion('type', [
    ComponentTextElement, ComponentRectElement, ComponentEllipseElement, ComponentLineElement, ComponentShapeElement,
    ImageElement, ComponentIconElement, ComponentQrElement, ComponentBarcodeElement,
    ComponentGroupElement as unknown as typeof RectElement, ComponentInstance,
  ]),
).meta({ id: 'ComponentElement', description: 'An element inside a component: numeric size/stroke/radius/module may be a "{param}" reference.' }) as z.ZodType<ComponentElement>;

/** Keys that may hold a `ParamRef` in component elements. */
export const PARAM_REF_KEYS = ['size', 'stroke', 'radius', 'module'] as const;

export const ELEMENT_TYPES = [
  'text', 'rect', 'ellipse', 'line', 'shape', 'image', 'icon', 'qr', 'barcode', 'group', 'component',
] as const satisfies readonly ElementType[];
