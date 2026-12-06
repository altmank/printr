/** Test fixture for the model tests (geometry, commands, clipboard, snap). Laid-out boxes are noted per element. */
import type { Template } from '@p1l/core';

export function fixtureDoc(): Template {
  return {
    schema: 'p1l-template/1',
    id: 'my/fixture',
    name: 'Fixture',
    media: { size: '30x50', margin: 12 },
    // content box (110,110,180,80)
    zones: [{ id: 'z', x: 100, y: 100, w: 200, h: 100, padding: 10 }],
    elements: [
      { id: 'a', type: 'rect', x: 10, y: 10, w: 50, h: 30 }, // (10,10,50,30)
      { id: 'b', type: 'rect', x: 100, y: 10, w: 40, h: 40 }, // (100,10,40,40)
      { id: 'zl', type: 'rect', zone: 'z', w: 60, h: 20 }, // centred: (170,140,60,20)
      { id: 'zf', type: 'text', text: 'Fill', zone: 'z' }, // fills: (110,110,180,80)
      { id: 'l', type: 'line', x1: 20, y1: 200, x2: 120, y2: 200, stroke: 2 }, // (19,199,102,2)
      {
        id: 'g', type: 'group', x: 200, y: 10, // (200,10,50,30)
        children: [
          { id: 'c1', type: 'rect', x: 0, y: 0, w: 20, h: 20 }, // (200,10,20,20)
          { id: 'c2', type: 'ellipse', x: 30, y: 10, w: 20, h: 20 }, // (230,20,20,20)
        ],
      },
      { id: 'lk', type: 'rect', x: 300, y: 150, w: 30, h: 30, locked: true }, // (300,150,30,30)
    ],
  };
}
