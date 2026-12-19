/**
 * Screen typography for the inline text editor: CSS that matches how the label draws a text element (family, weight,
 * size after `fit`, line height, alignment), plus `{field}` / `{=expr}` segmentation for the placeholder chips.
 */
import { FONT_WEIGHT_NAMES, fontInfo, insets, type Defaults, type TextElement } from '@p1l/core';
import { placeholderSpans } from '../model/placeholderSpans';

/** CSS stacks per font category, the same faces the preview renderer uses. */
const FAMILY: Record<string, string> = {
  sans: '"Inter Variable", Inter, system-ui, sans-serif',
  condensed: '"Arial Narrow", "Roboto Condensed", "Inter Variable", sans-serif',
  display: '"Arial Black", "Inter Variable", sans-serif',
  mono: '"JetBrains Mono", Consolas, ui-monospace, monospace',
  slab: 'Rockwell, "Roboto Slab", Georgia, serif',
  rounded: '"Nunito", "Arial Rounded MT Bold", "Inter Variable", sans-serif',
};

export function fontFamily(id: string | undefined): string {
  return FAMILY[fontInfo(id ?? 'inter')?.category ?? 'sans'] ?? '"Inter Variable", sans-serif';
}

export function fontWeight(el: TextElement, d: Defaults | undefined): number {
  const v = el.weight ?? d?.weight ?? 400;
  return typeof v === 'number' ? v : FONT_WEIGHT_NAMES[v];
}

export const DEFAULT_SIZE = 32;
export const DEFAULT_LINE_HEIGHT = 1.15;

/** Width of the widest line at `size` dots, from a text measurer (canvas `measureText` in the app). */
export type Measure = (line: string, size: number) => number;

export interface TextMetrics {
  /** Font size in dots after `fit`. */
  size: number;
  lineHeight: number;
  lines: number;
}

/**
 * The size a text element is drawn at, in dots: `size` for `fit: none`, else the largest size (within the fit rule
 * and min/max) whose lines fit the inner box.
 */
export function fittedSize(el: TextElement, d: Defaults | undefined, inner: { w: number; h: number }, text: string, measure: Measure): TextMetrics {
  const base = el.size ?? d?.size ?? DEFAULT_SIZE;
  const lh = el.lineHeight ?? DEFAULT_LINE_HEIGHT;
  const lines = text.split('\n');
  const fit = el.fit ?? 'none';
  if (fit === 'none') return { size: base, lineHeight: lh, lines: lines.length };
  const spacing = (line: string) => (el.letterSpacing ?? 0) * Math.max(0, line.length - 1);
  const widest = Math.max(1, ...lines.map((l) => measure(l, base) + spacing(l)));
  const byW = (base * Math.max(1, inner.w)) / widest;
  const byH = Math.max(1, inner.h) / (lines.length * lh);
  const best = Math.min(byW, byH);
  let size = fit === 'shrink' ? Math.min(base, best) : fit === 'grow' ? Math.max(base, best) : best;
  if (el.minSize !== undefined) size = Math.max(el.minSize, size);
  if (el.maxSize !== undefined) size = Math.min(el.maxSize, size);
  return { size, lineHeight: lh, lines: lines.length };
}

/** Inner box (element box minus padding). */
export function innerBox(el: TextElement, box: { w: number; h: number }): { t: number; r: number; b: number; l: number; w: number; h: number } {
  const p = insets(el.padding);
  return { ...p, w: Math.max(1, box.w - p.l - p.r), h: Math.max(1, box.h - p.t - p.b) };
}

export interface Segment {
  text: string;
  /** A placeholder, shown as a chip: `{field}` or `{=expr}`. */
  field: boolean;
  /** For `{=expr}`: the expression (text after `=`, trimmed), shown as the chip's tooltip. */
  expr?: string;
}

/** Split text into plain runs and placeholders (`{field}`, `{=expr}`; shown as chips), by core's placeholder rules. */
export function segments(text: string): Segment[] {
  const out: Segment[] = [];
  let last = 0;
  for (const sp of placeholderSpans(text)) {
    if (sp.start > last) out.push({ text: text.slice(last, sp.start), field: false });
    const raw = text.slice(sp.start, sp.end);
    out.push(sp.kind === 'expr' ? { text: raw, field: true, expr: sp.head.trim() } : { text: raw, field: true });
    last = sp.end;
  }
  if (last < text.length) out.push({ text: text.slice(last), field: false });
  return out;
}

/** CSS text-transform for the element's `transform`. */
export function cssTransform(t: TextElement['transform']): 'none' | 'uppercase' | 'lowercase' | 'capitalize' {
  return t === 'upper' ? 'uppercase' : t === 'lower' ? 'lowercase' : t === 'title' ? 'capitalize' : 'none';
}
