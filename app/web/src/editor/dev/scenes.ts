/**
 * Fixture documents for the #/ui showcase. Each is a valid schema v1 template that exercises one part of the editor.
 */
import type { Template } from '@p1l/core';

const base = (id: string, name: string, elements: Template['elements'], extra: Partial<Template> = {}): Template => ({
  schema: 'p1l-template/1',
  id: `showcase/${id}`,
  name,
  media: { size: '30x50', margin: 12 },
  elements,
  ...extra,
});

/** Line styles and fills, one box each. */
export const boxesDoc = (): Template =>
  base('boxes', 'Boxes and line styles', [
    { id: 'solid', type: 'rect', x: 14, y: 14, w: 108, h: 64, stroke: 3, strokeStyle: 'solid', radius: 8 },
    { id: 'dashed', type: 'rect', x: 138, y: 14, w: 108, h: 64, stroke: 3, strokeStyle: 'dashed', fill: 'gray25' },
    { id: 'dotted', type: 'rect', x: 262, y: 14, w: 108, h: 64, stroke: 3, strokeStyle: 'dotted', radius: 'pill' },
    { id: 'double', type: 'rect', x: 14, y: 92, w: 108, h: 64, stroke: 2, strokeStyle: 'double', fill: 'hatch' },
    { id: 'dashdot', type: 'rect', x: 138, y: 92, w: 108, h: 64, stroke: 3, strokeStyle: 'dash-dot', fill: 'dots' },
    { id: 'black', type: 'rect', x: 262, y: 92, w: 108, h: 64, fill: 'black', radius: 12 },
    { id: 'ell', type: 'ellipse', x: 14, y: 170, w: 108, h: 56, fill: 'gray50', stroke: 2 },
    { id: 'star', type: 'shape', shape: 'star', x: 150, y: 168, w: 60, h: 60, fill: 'black' },
    { id: 'warn', type: 'shape', shape: 'warning', x: 222, y: 168, w: 64, h: 58, stroke: 4, fill: 'none' },
    { id: 'chev', type: 'shape', shape: 'chevron', x: 298, y: 172, w: 72, h: 52, fill: 'crosshatch', stroke: 2 },
  ]);

/** Text, lines with arrowheads, icon, image and QR. */
export const elementsDoc = (): Template =>
  base('elements', 'Every element', [
    { id: 'title', type: 'text', text: 'FRAGILE', x: 14, y: 12, w: 200, h: 44, size: 40, weight: 'black', fit: 'shrink' },
    {
      id: 'inv', type: 'text', text: 'Handle with care', x: 14, y: 62, w: 200, h: 30, size: 20, weight: 'semibold',
      invert: true, radius: 6, align: 'center', valign: 'middle',
    },
    { id: 'arrow1', type: 'line', x1: 18, y1: 118, x2: 206, y2: 118, stroke: 3, arrowEnd: 'triangle' },
    { id: 'arrow2', type: 'line', x1: 18, y1: 146, x2: 206, y2: 146, stroke: 2, strokeStyle: 'dashed', arrowStart: 'dot', arrowEnd: 'open' },
    { id: 'icon', type: 'icon', icon: 'lucide:wine', x: 18, y: 166, w: 56, h: 56 },
    { id: 'icon2', type: 'icon', icon: 'lucide:umbrella', x: 86, y: 166, w: 56, h: 56, invert: true, radius: 8, padding: 8 },
    { id: 'img', type: 'image', src: GRADIENT_SVG, x: 150, y: 166, w: 64, h: 56, dither: 'floyd-steinberg', fit: 'cover' },
    { id: 'qr', type: 'qr', data: 'https://example.com/ship/48213', x: 232, y: 14, w: 138, h: 138, ecc: 'M' },
    { id: 'qrcap', type: 'text', text: 'Track parcel', x: 232, y: 160, w: 138, h: 24, size: 18, align: 'center', weight: 'medium' },
    { id: 'bar', type: 'barcode', format: 'code128', data: '48213', x: 232, y: 190, w: 138, h: 36 },
  ]);

/** Named zones; the body zone stacks three lines of text. */
export const zonesDoc = (): Template =>
  base('zones', 'Zones', [
    { id: 'hdrband', type: 'rect', zone: 'header', fill: 'black' },
    { id: 'hdr', type: 'text', text: 'PANTRY', zone: 'header', size: 36, weight: 'bold', color: 'white', align: 'center', valign: 'middle' },
    { id: 'l1', type: 'text', text: 'Basmati rice', zone: 'body', size: 30, weight: 'semibold' },
    { id: 'l2', type: 'text', text: 'Opened 05 Dec 2026', zone: 'body', size: 20 },
    { id: 'l3', type: 'text', text: 'Best before Mar 2027', zone: 'body', size: 20 },
    { id: 'sideicon', type: 'icon', icon: 'lucide:wheat', zone: 'side' },
  ], {
    zones: [
      { id: 'header', name: 'Header', x: 0, y: 0, w: 384, h: 64 },
      { id: 'body', name: 'Body', x: 12, y: 76, w: 260, h: 152, padding: 6, stack: { direction: 'column', gap: 6, justify: 'center' } },
      { id: 'side', name: 'Side', x: 284, y: 76, w: 88, h: 152, padding: 12 },
    ],
  });

/** A soft radial gradient (data URI) to show image dithering. */
const GRADIENT_SVG =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="56"><defs><radialGradient id="g" cx="35%" cy="35%" r="75%">' +
      '<stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#000"/></radialGradient></defs>' +
      '<rect width="64" height="56" fill="url(#g)"/></svg>',
  );
