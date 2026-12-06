import { layout, type Template } from '@p1l/core';
import { describe, expect, it } from 'vitest';
import { laidOut, setDrawnLayout } from '../model/geometry';
import { literalWhileEditing } from './useLabelBitmap';

const doc = {
  version: 1,
  name: 't',
  media: { size: '30x50' },
  elements: [
    { id: 'a', type: 'text', text: '{tag} and {{x}}', x: 0, y: 0, w: 100, h: 40 },
    { id: 'b', type: 'text', text: '{tag}', x: 0, y: 50, w: 100, h: 40 },
  ],
} as unknown as Template;

describe('literalWhileEditing', () => {
  it('escapes only the edited text so core draws its source', () => {
    const out = literalWhileEditing(doc, 'a');
    const [a, b] = out.elements;
    expect(a?.type === 'text' && a.text).toBe('{{tag}} and {{{{x}}}}');
    expect(b?.type === 'text' && b.text).toBe('{tag}');
  });

  it('leaves the doc alone when nothing is edited', () => {
    expect(literalWhileEditing(doc, null)).toBe(doc);
  });
});

describe('drawn layout while editing', () => {
  it('never feeds the escaped copy back as the element (typing must not double braces)', () => {
    const d = structuredClone(doc);
    setDrawnLayout(d, layout(literalWhileEditing(d, 'b'), {}));
    const el = laidOut(d, 'b')?.element;
    expect(el?.type === 'text' && el.text).toBe('{tag}');
  });
});
