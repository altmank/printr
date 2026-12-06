/**
 * @p1l/core — the P1L label engine. Browser-safe entry (no DOM globals at module top level).
 * Node-only helpers (canvas factory, CLI) are in `@p1l/core/node`.
 *
 * Docs: app/core/SCHEMA.md (template format) and app/core/API.md (this surface).
 */

// ── Schema: types + zod schemas ──────────────────────────────────────────────────────────────────────────
export * from './schema/common.ts';
export * from './schema/fields.ts';
export * from './schema/elements.ts';
export * from './schema/template.ts';
export {
  MEDIA_SIZES, DOTS_PER_MM, HEAD_WIDTH_DOTS, HEAD_WIDTH_MM, DEFAULT_MARGIN_DOTS, mediaInfo, resolveMedia, customMedia, orientFor,
  type MediaInfo, type MediaSpec, type MediaOptions, type Orientation,
} from './schema/media.ts';
export {
  parseTemplate, validateTemplate, parseComponent, parseLayout, parseLibraryIndex, effectiveZones, zoneComplete,
  type Issue, type ParseResult, type ValidateOptions,
} from './schema/validate.ts';

// ── Fields & placeholders ────────────────────────────────────────────────────────────────────────────────
export {
  resolveFields, isEmpty, BUILTIN_NAMES, FORMATTERS,
  type ResolvedFields, type ResolveOptions, type Value, type FieldIssue,
} from './fields/resolve.ts';
export { parsePlaceholders, placeholderNames, type Segment, type Formatter } from './fields/placeholders.ts';
export { formatDate, parseDate, addToDate } from './fields/dates.ts';

// ── Layout ───────────────────────────────────────────────────────────────────────────────────────────────
export {
  layout, anchorBox, insets, shrink, estimateText, applyTransform, resolveZoneBox,
  type Box, type LayoutOptions, type LayoutResult, type LaidOutElement, type LaidOutZone, type TextMeasurer,
} from './layout/layout.ts';
export { bindParamRefs, type ParamRefIssue } from './layout/params.ts';

// ── Render ───────────────────────────────────────────────────────────────────────────────────────────────
export { render, drawBitmap, type RenderOptions, type RenderResult } from './render/render.ts';
export { stickRisk, stickSpanDots, STICK_BAND_ROWS, STICK_ROW_FRACTION, STICK_SPAN_FRACTION, type StickBand, type StickRisk } from './render/ink.ts';
export type { TextReport } from './render/text.ts';
export {
  browserCanvasFactory,
  type CanvasFactory, type RenderCanvas, type RenderContext2D, type AssetResolver, type DrawableImage,
} from './render/canvas.ts';
export { toBitmap1, toLuma, lumaToBitmap1, bayerThreshold, type DitherOptions } from './render/dither.ts';
export { toHeadBitmap, headLeft, type HeadOptions } from './render/head.ts';
export { createBitmap1, getDot, setDot, type Bitmap1 } from './bitmap.ts';

// ── Fonts & icons ────────────────────────────────────────────────────────────────────────────────────────
export { listFonts, fontInfo, nearestWeight, FONTS, DEFAULT_FONT, type FontInfo } from './fonts/registry.ts';
export { listIconSets, searchIcons, getIconSvg, type IconHit, type IconSetInfo, type IconSearchOptions } from './icons/icons.ts';

// ── Printing ─────────────────────────────────────────────────────────────────────────────────────────────
export { encodeJob, parseStatus, HEAD_DOTS, ROW_BYTES, FEED_ROWS, JOB_HEADER } from './encode/encode.ts';
export { P1L_BLE, type Transport, type DeviceInfo, type WriteJobOptions } from './transport/types.ts';
export {
  TracingTransport, writeSchedule, compareSchedule, PYTHON_ENVELOPE,
  type Trace, type TraceEvent, type WriteSchedule, type ScheduleTolerance,
} from './transport/tracing.ts';
export { Printer, PrinterError, type PrinterOptions } from './printer/printer.ts';
export { DEFAULT_PACE, planJob, type Pace, type PlannedChunk } from './printer/pacing.ts';
export type {
  PrinterApi, PrinterStatus, PrintOptions, PrintProgress, PrintPhase, PrinterErrorCode,
} from './printer/types.ts';

export { NotImplementedError } from './errors.ts';

// ── Template registry (docs/registry.md) ─────────────────────────────────────────────────────────────────
export * from './registry/index.ts';
