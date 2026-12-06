/**
 * Keeps a <canvas> showing the label, as the printer's dots (1 dot = 1 px, upscaled crisp by CSS) or smooth at
 * zoom × devicePixelRatio (1 canvas px = 1 device px): re-renders ~30 ms after the doc or look changes, latest wins.
 * Each finished render's report goes to `onReport`. Text being edited inline is drawn by core like everything else
 * (fit, wrap and clipping exactly as printed), but literally: `{field}` shows as typed, so the inline editor's caret
 * and selection land on the drawn characters.
 * If core cannot draw a state, the last good drawing stays up.
 */
import { drawBitmap, type Template } from '@p1l/core';
import { produce } from 'immer';
import { useEffect, useRef, type RefObject } from 'react';
import { setDrawnLayout } from '../model/geometry';
import { locate } from '../model/tree';
import type { RenderReport } from '../model/types';
import { renderPreview, type Look } from './renderPreview';

/** `{{` and `}}` are literal braces in core placeholders. */
const literal = (text: string): string => text.replace(/[{}]/g, (c) => c + c);

/** The doc as drawn under the inline editor: the edited text draws its source, placeholders and all. */
export function literalWhileEditing(doc: Template, editingId: string | null): Template {
  if (!editingId) return doc;
  return produce(doc, (d) => {
    const hit = locate(d, editingId);
    if (hit?.el.type === 'text') hit.el.text = literal(hit.el.text);
  });
}

const DEBOUNCE_MS = 30;

function tokenColor(el: Element, name: string, fallback: string): string {
  return getComputedStyle(el).getPropertyValue(name).trim() || fallback;
}

export function useLabelBitmap(
  canvasRef: RefObject<HTMLCanvasElement | null>,
  doc: Template,
  editingId: string | null,
  look: { dots: boolean; scale: number },
  onReport: (report: RenderReport) => void,
): void {
  const seq = useRef(0);
  const report = useRef(onReport);
  useEffect(() => {
    report.current = onReport;
  });
  useEffect(() => {
    const my = ++seq.current;
    const t = window.setTimeout(() => {
      const c0 = canvasRef.current;
      if (!c0) return;
      const ink = tokenColor(c0, '--dot', 'black');
      const paper = tokenColor(c0, '--paper', 'white');
      const how: Look = look.dots ? { dots: true } : { dots: false, scale: look.scale, ink, paper };
      void renderPreview(literalWhileEditing(doc, editingId), {}, how).then(({ bitmap, report: r, ok, smooth, layout }) => {
        const c = canvasRef.current;
        if (my !== seq.current || !c) return;
        if (!ok) return; // keep the last good drawing
        if (layout) setDrawnLayout(doc, layout);
        report.current(r);
        if (smooth) {
          if (c.width !== smooth.width) c.width = smooth.width;
          if (c.height !== smooth.height) c.height = smooth.height;
          c.getContext('2d')?.drawImage(smooth as CanvasImageSource, 0, 0);
          return;
        }
        if (c.width !== bitmap.width) c.width = bitmap.width;
        if (c.height !== bitmap.height) c.height = bitmap.height;
        const ctx = c.getContext('2d');
        if (ctx) drawBitmap(ctx, bitmap, 1, 0, 0, ink, paper);
      });
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(t);
  }, [canvasRef, doc, editingId, look.dots, look.scale]);
}
