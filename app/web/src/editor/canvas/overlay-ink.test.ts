/**
 * The overlay draws where the label really prints. For each element type, zoom, device-pixel ratio, orientation and
 * right-angle rotation, the core renderer prints the element alone; the outline the overlay would draw (same corners,
 * same screen transform) must match the printed ink's bounds within 1 device pixel. QR codes, icons and barcodes keep
 * a quiet zone or padding inside their box, and a shape's points can rasterise a dot short of it, so for those the
 * ink must sit inside the outline. Text is outlined as its box (what the handles edit), so its ink sits inside too;
 * its ink frame (what snapping aligns to) must hug the printed dots within 1 dot. Lines are outlined as their stroke
 * along the segment, as the overlay draws them.
 */
import { getDot, render, type Bitmap1, type Element, type Template } from '@p1l/core';
import { nodeCanvasFactory, nodeFontResolver } from '@p1l/core/node/index.ts';
import { describe, expect, it } from 'vitest';
import { cornersOf, footprintOf, labelSize, laidOut, lineEnds, lineStroke } from '../model/geometry';
import { inkInsets } from './renderPreview';
import { paintSize, screenView } from './transform';

const factory = nodeCanvasFactory();

type Edges = { x0: number; y0: number; x1: number; y1: number };

function inkDots(bm: Bitmap1): Edges | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < bm.height; y++) {
    for (let x = 0; x < bm.width; x++) {
      if (!getDot(bm, x, y)) continue;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x + 1);
      y1 = Math.max(y1, y + 1);
    }
  }
  return x1 < 0 ? null : { x0, y0, x1, y1 };
}

const CASES: { name: string; tight: boolean; el: Element }[] = [
  { name: 'text', tight: false, el: { id: 'e', type: 'text', text: 'Hi there', x: 20, y: 90, w: 200, h: 60, size: 32 } as Element },
  { name: 'text centred bold', tight: false, el: { id: 'e', type: 'text', text: 'HW-014', x: 40, y: 96, w: 160, h: 48, size: 28, weight: 'bold', align: 'center', valign: 'middle' } as Element },
  { name: 'rect', tight: true, el: { id: 'e', type: 'rect', x: 60, y: 90, w: 120, h: 60, stroke: 2 } as Element },
  { name: 'filled ellipse', tight: true, el: { id: 'e', type: 'ellipse', x: 72, y: 88, w: 96, h: 64, fill: 'black' } as Element },
  { name: 'arrow shape', tight: false, el: { id: 'e', type: 'shape', shape: 'arrow', x: 60, y: 92, w: 120, h: 56 } as Element },
  { name: 'line', tight: true, el: { id: 'e', type: 'line', x1: 30, y1: 120, x2: 210, y2: 120, stroke: 4 } as Element },
  { name: 'qr', tight: false, el: { id: 'e', type: 'qr', data: 'https://example.com/a', x: 80, y: 80, w: 80, h: 80 } as Element },
  { name: 'icon', tight: false, el: { id: 'e', type: 'icon', icon: 'lucide:flame', x: 96, y: 96, w: 48, h: 48 } as Element },
];

const ZOOMS = [0.5, 1, 1.37, 2.5, 4];
const DPRS = [1, 1.5, 2];
const ORIENTATIONS = ['portrait', 'landscape'] as const;
const ROTATIONS = [0, 90, 270];
/** A fractional pan, so the device-pixel snapping of the origin is exercised. */
const PAN = { panX: 37.3, panY: 21.7 };

function doc(el: Element, orientation: 'portrait' | 'landscape', rotation: number): Template {
  const turned = rotation && el.type !== 'line' ? { ...el, rotation } : el;
  return { version: 1, name: 't', media: { size: '30x50', orientation }, elements: [turned] } as unknown as Template;
}

/** A horizontal line's stroke: the segment the overlay draws, thickened by the stroke. */
function strokeCorners(t: Template): { x: number; y: number }[] | undefined {
  const le = laidOut(t, 'e');
  const ends = le ? lineEnds(t, le) : undefined;
  if (!le || !ends || le.element.type !== 'line') return undefined;
  const h = lineStroke(t, le.element) / 2;
  return [{ x: ends.x1, y: ends.y1 - h }, { x: ends.x2, y: ends.y2 + h }];
}

describe('overlay outline matches printed ink', () => {
  for (const c of CASES) {
    for (const orientation of ORIENTATIONS) {
      for (const rotation of c.el.type === 'line' ? [0] : ROTATIONS) {
        it(`${c.name}, ${orientation}, ${rotation}°`, async () => {
          const t = doc(c.el, orientation, rotation);
          const r = await render(t, {}, { canvasFactory: factory, fonts: nodeFontResolver, mode: 'print' });
          const ink = inkDots(r.bitmap);
          expect(ink, 'element printed nothing').not.toBeNull();
          if (!ink) return;
          const corners = c.el.type === 'line' ? strokeCorners(t) : cornersOf(t, 'e');
          expect(corners).toBeDefined();
          if (!corners) return;
          const label = labelSize(t);
          const xsD = corners.map((q) => q.x);
          const ysD = corners.map((q) => q.y);
          const dbg = `outline dots ${Math.min(...xsD)},${Math.min(...ysD)}..${Math.max(...xsD)},${Math.max(...ysD)} ink ${ink.x0},${ink.y0}..${ink.x1},${ink.y1}`;
          expect({ w: r.bitmap.width, h: r.bitmap.height }).toEqual(label);
          for (const zoom of ZOOMS) {
            for (const dpr of DPRS) {
              const sv = screenView({ zoom, ...PAN }, dpr);
              const paint = paintSize(label, zoom, dpr);
              // Painted canvas: its top-left on the snapped origin, each dot paint.devW / label.w device px.
              const sx = paint.devW / label.w;
              const sy = paint.devH / label.h;
              const ox = sv.panX * dpr;
              const oy = sv.panY * dpr;
              const printed = { x0: ox + ink.x0 * sx, y0: oy + ink.y0 * sy, x1: ox + ink.x1 * sx, y1: oy + ink.y1 * sy };
              // Overlay: the same corners through the same screen view, in device px.
              const xs = corners.map((q) => (sv.panX + q.x * zoom) * dpr);
              const ys = corners.map((q) => (sv.panY + q.y * zoom) * dpr);
              const drawn = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
              const where = `zoom ${zoom}, dpr ${dpr}; ${dbg}`;
              if (c.tight) {
                expect(Math.abs(drawn.x0 - printed.x0), `left, ${where}`).toBeLessThanOrEqual(1);
                expect(Math.abs(drawn.y0 - printed.y0), `top, ${where}`).toBeLessThanOrEqual(1);
                expect(Math.abs(drawn.x1 - printed.x1), `right, ${where}`).toBeLessThanOrEqual(1);
                expect(Math.abs(drawn.y1 - printed.y1), `bottom, ${where}`).toBeLessThanOrEqual(1);
              } else {
                expect(printed.x0, `left, ${where}`).toBeGreaterThanOrEqual(drawn.x0 - 1);
                expect(printed.y0, `top, ${where}`).toBeGreaterThanOrEqual(drawn.y0 - 1);
                expect(printed.x1, `right, ${where}`).toBeLessThanOrEqual(drawn.x1 + 1);
                expect(printed.y1, `bottom, ${where}`).toBeLessThanOrEqual(drawn.y1 + 1);
              }
            }
          }
        });
      }
    }
  }
});

describe('text ink frame hugs the printed dots', () => {
  for (const c of CASES.filter((k) => k.el.type === 'text')) {
    for (const orientation of ORIENTATIONS) {
      for (const rotation of ROTATIONS) {
        it(`${c.name}, ${orientation}, ${rotation}°`, async () => {
          const t = doc(c.el, orientation, rotation);
          const r = await render(t, {}, { canvasFactory: factory, fonts: nodeFontResolver, mode: 'print' });
          const ink = inkDots(r.bitmap);
          const f = footprintOf(t, 'e', inkInsets(r.layout, r.text, r.bitmap));
          expect(ink && f).toBeTruthy();
          if (!ink || !f) return;
          expect(Math.abs(f.x - ink.x0)).toBeLessThanOrEqual(1);
          expect(Math.abs(f.y - ink.y0)).toBeLessThanOrEqual(1);
          expect(Math.abs(f.x + f.w - ink.x1)).toBeLessThanOrEqual(1);
          expect(Math.abs(f.y + f.h - ink.y1)).toBeLessThanOrEqual(1);
        });
      }
    }
  }
});
