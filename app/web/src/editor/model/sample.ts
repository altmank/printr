import type { Template } from '@p1l/core';

/**
 * A realistic starter document: used when the designer opens an id the label store doesn't know yet (dev) and as the
 * fixture for editor tests and screenshots.
 */
export function sampleDoc(id = 'my/sample'): Template {
  return {
    schema: 'p1l-template/1',
    id,
    name: 'Pipe tag: hot water',
    media: { size: '30x50', margin: 12 },
    fields: [
      { id: 'location', type: 'text', label: 'Location', default: 'Boiler room B2', placeholder: 'Boiler room B2' },
      { id: 'tag', type: 'text', label: 'Tag number', default: 'HW-014' },
    ],
    zones: [
      { id: 'header', name: 'Header', x: 12, y: 8, w: 360, h: 64 },
      { id: 'body', name: 'Body', x: 12, y: 84, w: 252, h: 144, padding: 4 },
    ],
    elements: [
      { id: 'band', name: 'Header band', type: 'rect', zone: 'header', fill: 'black' },
      { id: 'icon', name: 'Flame', type: 'icon', icon: 'lucide:flame', color: 'white', x: 22, y: 16, w: 48, h: 48 },
      {
        id: 'title', name: 'Title', type: 'text', text: 'HOT WATER', x: 80, y: 16, w: 284, h: 48,
        size: 40, weight: 'bold', color: 'white', valign: 'middle', fit: 'shrink',
      },
      {
        id: 'loc', name: 'Location', type: 'text', text: '{location}', zone: 'body', x: 0, y: 0, w: 244, h: 40,
        size: 28, weight: 'semibold', anchor: 'top-left', fit: 'shrink',
      },
      {
        id: 'flow', name: 'Flow arrow', type: 'shape', shape: 'arrow', x: 16, y: 150, w: 120, h: 56,
        fill: 'gray50', stroke: 3,
      },
      { id: 'tagno', name: 'Tag number', type: 'text', text: '{tag}', x: 148, y: 158, w: 116, h: 40, size: 28, weight: 'bold' },
      { id: 'divider', name: 'Divider', type: 'line', x1: 276, y1: 88, x2: 276, y2: 224, stroke: 2, strokeStyle: 'dashed' },
      { id: 'qr', name: 'QR', type: 'qr', data: 'https://example.com/assets/{tag}', x: 292, y: 96, w: 80, h: 80, ecc: 'M' },
      { id: 'caption', name: 'Caption', type: 'text', text: 'SCAN', x: 292, y: 184, w: 80, h: 24, size: 18, align: 'center', weight: 'medium' },
    ],
  };
}
