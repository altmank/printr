/**
 * One entry point for drawing a label in the app (thumbnails, quick print preview, editor, print bitmaps).
 * Wraps core `render` with the bundled library's lookups and turns its 1-bit image into a preview canvas.
 */
import {
  browserCanvasFactory, drawBitmap, render,
  type Bitmap1, type FieldValues, type Issue, type LayoutResult, type MediaSpec, type StickRisk, type Template, type TextReport,
} from '@p1l/core';
import { assetsFor, libraryLookups } from '@/library/catalog';

export interface RenderLabelOptions {
  /** `preview` (default): dots upscaled by `scale`. `print`: the 1-bit image at 1 dot = 1 px. */
  mode?: 'preview' | 'print';
  /** Integer preview scale (default 2). */
  scale?: number;
  /** Clock for `today` (thumbnails and tests pass a fixed date). */
  now?: Date;
  /** 0-based copy index in a run (counters advance per copy) and total copies. */
  copyIndex?: number;
  copies?: number;
  ink?: string;
  paper?: string;
  /** Lay out on other stock than the template's own (a roll from My rolls, a size from `media.supports`). */
  media?: MediaSpec | undefined;
}

export interface RenderedLabel {
  readonly canvas: HTMLCanvasElement;
  /** Exact print image, 384 dots wide. */
  readonly bitmap: Bitmap1;
  readonly layout: LayoutResult;
  /** Layout and field problems (missing required fields, unknown placeholders…). */
  readonly issues: readonly Issue[];
  /** Full-width black bands that may make vinyl labels stick (core's detection, rows of `bitmap`, unchanged). */
  readonly stickRisk: StickRisk;
  /** Per text element id: size used, ink bounds, overflow flags (core's report of what was printed). */
  readonly text: ReadonlyMap<string, TextReport>;
  /** Ids of text elements whose text does not fit (clipped, cut short or ellipsized). */
  readonly overflow: readonly string[];
}

function toPreview(bitmap: Bitmap1, scale: number, ink: string, paper: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = bitmap.width * scale;
  c.height = bitmap.height * scale;
  const ctx = c.getContext('2d');
  if (ctx) drawBitmap(ctx, bitmap, scale, 0, 0, ink, paper);
  return c;
}

/** Renders through core. Rejects when core cannot draw the template; callers show their error state. */
export async function renderLabel(template: Template, values: FieldValues = {}, opts: RenderLabelOptions = {}): Promise<RenderedLabel> {
  if (typeof document === 'undefined') throw new Error('renderLabel needs a browser canvas');
  const scale = Math.max(1, Math.round(opts.scale ?? 2));
  const resolve = { ...(opts.now ? { now: opts.now } : {}), copyIndex: opts.copyIndex ?? 0, copies: opts.copies ?? 1 };
  const assets = assetsFor(template.id);
  const r = await render(template, values, { ...libraryLookups, canvasFactory: browserCanvasFactory(), resolve, mode: 'print',
    ...(assets ? { assets } : {}),
    ...(opts.media ? { media: opts.media } : {}),
  });
  const canvas = opts.mode === 'print'
    ? toPreview(r.bitmap, 1, '#000', '#fff')
    : toPreview(r.bitmap, scale, opts.ink ?? '#111', opts.paper ?? '#fff');
  release(r.canvas);
  const overflow = [...r.text].filter(([, t]) => t.overflow).map(([id]) => id);
  return { canvas, bitmap: r.bitmap, layout: r.layout, issues: mergeIssues(r.layout.issues, r.issues), text: r.text, overflow, stickRisk: r.stickRisk };
}

/** Layout issues plus what the renderer couldn't draw (unknown icon, image not loaded, QR too long), once each. */
export function mergeIssues(...lists: readonly (readonly Issue[])[]): Issue[] {
  const seen = new Set<string>();
  return lists.flat().filter((i) => {
    const k = `${i.severity}|${i.path}|${i.message}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Free core's working canvas now instead of at the next GC: a grid of thumbnails otherwise piles up canvas memory. */
function release(c: unknown) {
  if (typeof HTMLCanvasElement !== 'undefined' && c instanceof HTMLCanvasElement) {
    c.width = 0;
    c.height = 0;
  }
}

/** Values a thumbnail shows: the first sample, else field defaults (core fills defaults for missing values). */
export function thumbnailValues(template: Template): FieldValues {
  return template.samples?.[0]?.values ?? {};
}
