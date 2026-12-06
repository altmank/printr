/**
 * The editor's one swap point for drawing the label: the exact 1-bit print bitmap (1 dot = 1 px) plus what the
 * renderer reports (text that overflowed, what each text element really drew), and for the design canvas a smooth
 * (anti-aliased) drawing at screen resolution from the same render call, so its layout is the print layout.
 * Both looks call core with the library's lookups and assets (as `@/render` does) and keep core's draw issues, which
 * `renderLabel` drops. Field values default to each field's `default`. If core cannot draw the document, the result is a blank sheet of the right size, so the paper still shows
 * at the true aspect.
 */
import { browserCanvasFactory, createBitmap1, getDot, render, type Bitmap1, type RenderCanvas, type Box, type LaidOutElement, type FieldValues, type LayoutResult, type Template, type TextReport } from '@p1l/core';
import { assetsFor, libraryLookups } from '@/library/catalog';
import { insetsOf, labelSize, type InkMap, type Insets } from '../model/geometry';
import { EMPTY_REPORT, type RenderReport } from '../model/types';

export interface Preview {
  readonly bitmap: Bitmap1;
  readonly report: RenderReport;
  /** False when core could not draw: the bitmap is a blank sheet. */
  readonly ok: boolean;
  /** The layout core drew (measured text); absent when it could not draw. */
  readonly layout?: LayoutResult;
  /** The smooth drawing, when asked for: round(w × scale) × round(h × scale) device pixels. */
  readonly smooth?: RenderCanvas;
}

/** How the design canvas looks: the printer's dots, or smooth at `scale` device pixels per dot. */
export type Look = { readonly dots: true } | { readonly dots: false; readonly scale: number; readonly ink: string; readonly paper: string };

/** Renderer issues keyed by layout id (issue paths are layout paths such as `elements[3]`). */
export function problemsOf(layout: LayoutResult, issues: readonly { path: string; message: string }[]): Map<string, string> {
  const byPath = new Map(layout.elements.map((e) => [e.path, e.id]));
  const out = new Map<string, string>();
  for (const i of issues) {
    const id = byPath.get(i.path);
    if (id !== undefined && !out.has(id)) out.set(id, i.message);
  }
  return out;
}

const overflowOf = (text: ReadonlyMap<string, TextReport>): string[] => [...text].filter(([, t]) => t.overflow).map(([id]) => id);

/** Axis-aligned bounds of `b` turned by a right angle about `about`'s centre. */
function turnBox(b: Box, about: Box, deg: number): Box {
  const q = ((deg % 360) + 360) % 360;
  if (q === 0) return b;
  const cx = about.x + about.w / 2;
  const cy = about.y + about.h / 2;
  const dx = b.x + b.w / 2 - cx;
  const dy = b.y + b.h / 2 - cy;
  const [mx, my] = q === 90 ? [-dy, dx] : q === 180 ? [-dx, -dy] : [dy, -dx];
  const [w, h] = q === 180 ? [b.w, b.h] : [b.h, b.w];
  return { x: cx + mx - w / 2, y: cy + my - h / 2, w, h };
}

/**
 * The dots that really print for one text: the reported ink (glyph bounds, which can include anti-aliasing that the
 * 1-bit threshold drops) shrunk to the set dots found within it, plus a 1-dot margin for edges the report
 * under-measured. Only for black, un-nested text at a right angle, where set dots near the text are the text.
 */
export function tightenInk(bitmap: Bitmap1, e: LaidOutElement, ink: Box): Box {
  const el = e.element;
  if (el.type !== 'text' || e.rotation % 90 !== 0 || e.ancestors.length > 0) return ink;
  if (el.invert || (el.color ?? e.defaults?.color ?? 'black') !== 'black') return ink;
  // Search where the text landed on the label (turned with its box), inside its turned box.
  const area = turnBox(ink, e.box, e.rotation);
  const frame = turnBox(e.box, e.box, e.rotation);
  const x0 = Math.max(0, Math.floor(area.x) - 1, Math.floor(frame.x));
  const y0 = Math.max(0, Math.floor(area.y) - 1, Math.floor(frame.y));
  const x1 = Math.min(bitmap.width, Math.ceil(area.x + area.w) + 1, Math.ceil(frame.x + frame.w));
  const y1 = Math.min(bitmap.height, Math.ceil(area.y + area.h) + 1, Math.ceil(frame.y + frame.h));
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -1;
  let maxY = -1;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      if (!getDot(bitmap, x, y)) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return ink;
  // Back into the element's own frame (the same right angle, the other way).
  return turnBox({ x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 }, e.box, -e.rotation);
}

/** Text ink as insets of each element's laid-out box (ink and box share the element's unrotated frame). */
export function inkInsets(layout: LayoutResult, text: ReadonlyMap<string, TextReport>, bitmap?: Bitmap1): InkMap {
  const out = new Map<string, Insets>();
  for (const e of layout.elements) {
    const ink = text.get(e.id)?.ink;
    if (ink) out.set(e.id, insetsOf(e.box, bitmap ? tightenInk(bitmap, e, ink) : ink));
  }
  return out;
}

export async function renderPreview(doc: Template, values: FieldValues = {}, look: Look = { dots: true }): Promise<Preview> {
  try {
    const assets = assetsFor(doc.id);
    const base = { ...libraryLookups, canvasFactory: browserCanvasFactory(), ...(assets ? { assets } : {}) };
    const r = look.dots
      ? await render(doc, values, { ...base, mode: 'print' })
      : await render(doc, values, { ...base, mode: 'preview', smooth: true, scale: look.scale, ink: look.ink, paper: look.paper });
    const report = { overflow: overflowOf(r.text), text: r.text, ink: inkInsets(r.layout, r.text, r.bitmap), problems: problemsOf(r.layout, r.issues), stick: r.stickRisk.bands };
    return look.dots ? { bitmap: r.bitmap, report, ok: true, layout: r.layout } : { bitmap: r.bitmap, report, ok: true, layout: r.layout, smooth: r.canvas };
  } catch {
    const { w, h } = labelSize(doc);
    return { bitmap: createBitmap1(Math.max(1, Math.round(w)), Math.max(1, Math.round(h))), report: EMPTY_REPORT, ok: false };
  }
}
