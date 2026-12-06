/**
 * Label stock. A label's canvas is the design area in dots. `portrait` (default): canvas width runs across the
 * 384-dot head and height along the feed. `landscape`: the design is turned 90° onto the stock, so the canvas is
 * the label's length wide. Labels narrower than the head (48 mm) get a narrower canvas; `toHeadBitmap` places it on
 * the head row (centred by default, plus a calibration offset).
 */
export const DOTS_PER_MM = 8;
export const HEAD_WIDTH_DOTS = 384;
export const HEAD_WIDTH_MM = HEAD_WIDTH_DOTS / DOTS_PER_MM;

export type Orientation = 'portrait' | 'landscape';

export interface MediaInfo {
  /** Size key: a built-in (`30x50`, `50x80`, `40x60`), an app-configured key, or `WxL` for inline sizes. */
  readonly key: string;
  readonly label: string;
  /** Canvas (design) size in dots. */
  readonly width: number;
  readonly height: number;
  /** Physical label size in mm: across the head, along the feed. */
  readonly widthMm: number;
  readonly lengthMm: number;
  /** Gap between labels on the liner, mm (informational; the printer senses gaps itself). */
  readonly gapMm?: number | undefined;
  readonly orientation: Orientation;
  /** Dots across the head that the label covers (≤ 384). */
  readonly headDots: number;
  /** Rows sent per label (before the 5 feed rows the encoder adds). */
  readonly rows: number;
  /** Printed and checked on real stock. Unverified sizes print, but their mapping may still change. */
  readonly verified: boolean;
  /** Not a REEKON stock size (app-configured or third-party roll). */
  readonly custom: boolean;
}

export interface MediaOptions {
  key?: string;
  label?: string;
  gapMm?: number | undefined;
  orientation?: Orientation | undefined;
  /** Override the printable rows/dots when the stock's printable area differs from its size (REEKON 50x80). */
  headDots?: number;
  rows?: number;
  verified?: boolean;
  custom?: boolean;
}

/** Canvas for a label of the given physical size: mm × 8 dots, clipped to the head width. */
export function customMedia(widthMm: number, lengthMm: number, o: MediaOptions = {}): MediaInfo {
  const orientation = o.orientation ?? 'portrait';
  const headDots = o.headDots ?? Math.min(HEAD_WIDTH_DOTS, Math.round(widthMm * DOTS_PER_MM));
  const rows = o.rows ?? Math.max(1, Math.round(lengthMm * DOTS_PER_MM));
  const [width, height] = orientation === 'portrait' ? [headDots, rows] : [rows, headDots];
  return {
    key: o.key ?? `${widthMm}x${lengthMm}`, label: o.label ?? `${widthMm} × ${lengthMm} mm`,
    width, height, widthMm, lengthMm, gapMm: o.gapMm, orientation, headDots, rows,
    verified: o.verified ?? false, custom: o.custom ?? true,
  };
}

/**
 * Built-in sizes. REEKON keys are the official app's names: `30x50` is 50 mm across × 30 mm long, `50x80` is
 * 50 mm across × 80 mm long. Treat keys as names; use `widthMm`/`lengthMm` for geometry.
 */
export const MEDIA_SIZES: Readonly<Record<string, MediaInfo>> = {
  '30x50': customMedia(50, 30, { key: '30x50', label: '50 × 30 mm', headDots: 384, rows: 240, verified: true, custom: false }),
  // Like the official app: 49 × 78 mm stretched to 392×624, right 8 dots lost. Not yet printed.
  '50x80': customMedia(50, 80, { key: '50x80', label: '50 × 80 mm', headDots: 384, rows: 624, custom: false }),
  // Example custom size: 40 × 60 mm third-party rolls (Phomemo M110 / Supvan T50M stock), 320×480 dots.
  '40x60': customMedia(40, 60, { key: '40x60', label: '40 × 60 mm', gapMm: 2 }),
};

/** Media as written in a template or chosen in the app: a size key, or an explicit mm size. */
export interface MediaSpec {
  readonly size?: string | undefined;
  readonly widthMm?: number | undefined;
  readonly lengthMm?: number | undefined;
  readonly gapMm?: number | undefined;
  readonly orientation?: Orientation | undefined;
}

/**
 * Resolve media to a canvas. Explicit `widthMm` + `lengthMm` win over `size`. `sizes` adds app-configured sizes
 * (they override built-ins with the same key). `orientation` turns any size. Undefined if unknown or incomplete.
 */
export function resolveMedia(spec: MediaSpec | string, sizes?: Readonly<Record<string, MediaInfo>>): MediaInfo | undefined {
  const s: MediaSpec = typeof spec === 'string' ? { size: spec } : spec;
  if (s.widthMm && s.lengthMm) return customMedia(s.widthMm, s.lengthMm, { gapMm: s.gapMm, orientation: s.orientation });
  const base = s.size === undefined ? undefined : (sizes?.[s.size] ?? MEDIA_SIZES[s.size]);
  if (!base || !s.orientation || s.orientation === base.orientation) return base;
  return { ...base, orientation: s.orientation, width: base.height, height: base.width };
}

/** Resolve or throw (for callers that already validated). */
export function mediaInfo(spec: MediaSpec | string, sizes?: Readonly<Record<string, MediaInfo>>): MediaInfo {
  const m = resolveMedia(spec, sizes);
  if (!m) throw new RangeError(`unknown media ${JSON.stringify(spec)}`);
  return m;
}

/**
 * The way to turn `target` stock for a design made on `native` media: the orientation whose canvas aspect ratio is
 * closest to the native canvas (a wide design goes landscape, a tall one portrait; a tie keeps portrait). An
 * orientation set explicitly in `target` is kept. Returns `target` unchanged when either side is unknown.
 * `layout()` applies this to `LayoutOptions.media`, so `supports: ["40x60"]` means 40x60 at its natural orientation.
 */
export function orientFor(
  native: MediaSpec | string,
  target: MediaSpec | string,
  sizes?: Readonly<Record<string, MediaInfo>>,
): MediaSpec {
  const t: MediaSpec = typeof target === 'string' ? { size: target } : target;
  if (t.orientation) return t;
  const n = resolveMedia(native, sizes);
  const portrait = resolveMedia({ ...t, orientation: 'portrait' }, sizes);
  if (!n || !portrait) return t;
  const misfit = (w: number, h: number) => Math.abs(Math.log(w / h / (n.width / n.height)));
  const orientation: Orientation = misfit(portrait.height, portrait.width) < misfit(portrait.width, portrait.height) ? 'landscape' : 'portrait';
  return { ...t, orientation };
}

/** Default safe area: 1 mm inside the label edge. */
export const DEFAULT_MARGIN_DOTS = DOTS_PER_MM;
