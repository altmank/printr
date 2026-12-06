import { layout, type LayoutResult, type Template } from '@p1l/core';
import { describe, expect, it } from 'vitest';
import { problemsOf } from './renderPreview';

const doc: Template = {
  schema: 'p1l-template/1',
  id: 'my/t',
  name: 't',
  media: { size: '30x50' },
  elements: [
    { type: 'rect', id: 'a', x: 0, y: 0, w: 10, h: 10 },
    { type: 'qr', id: 'q', x: 20, y: 0, w: 40, h: 40, data: 'x' },
  ],
};

describe('problemsOf', () => {
  const lay: LayoutResult = layout(doc, {});
  const qrPath = lay.elements.find((e) => e.id === 'q')!.path;

  it('maps renderer issue paths to layout ids, first message wins', () => {
    const m = problemsOf(lay, [
      { path: qrPath, message: 'QR data is too long' },
      { path: qrPath, message: 'second' },
    ]);
    expect([...m]).toEqual([['q', 'QR data is too long']]);
  });

  it('ignores document-level and unknown paths', () => {
    expect(problemsOf(lay, [{ path: '', message: 'doc' }, { path: 'elements[99]', message: 'gone' }]).size).toBe(0);
  });
});
