/**
 * Group boxes come from the layout core really drew: a stack group placed by a library layout preset (zones) with
 * auto-height text must enclose its children where they print, inside the label.
 */
import { render, type Box, type Template } from '@p1l/core';
import { nodeCanvasFactory, nodeFontResolver } from '@p1l/core/node/index.ts';
import { describe, expect, it } from 'vitest';
import { getBundledTemplate, libraryLookups } from '@/library/catalog';
import { boxOf, labelSize, setDrawnLayout } from '../model/geometry';

const inside = (inner: Box, outer: Box, slop = 0.5) =>
  inner.x >= outer.x - slop && inner.y >= outer.y - slop && inner.x + inner.w <= outer.x + outer.w + slop && inner.y + inner.h <= outer.y + outer.h + slop;

describe('stack group box', () => {
  const doc = getBundledTemplate('workshop/drawer-hardware')!;

  it('uses the layout preset zones before the first render', () => {
    const b = boxOf(doc, 'stack')!;
    const { w } = labelSize(doc);
    expect(b.x).toBeGreaterThanOrEqual(88);
    expect(b.x + b.w).toBeLessThanOrEqual(w);
  });

  it('encloses its children as drawn, inside the label', async () => {
    const r = await render(doc, {}, { ...libraryLookups, canvasFactory: nodeCanvasFactory(), fonts: nodeFontResolver, mode: 'print' });
    setDrawnLayout(doc, r.layout);
    const g = boxOf(doc, 'stack')!;
    const { w, h } = labelSize(doc);
    expect(inside(g, { x: 0, y: 0, w, h })).toBe(true);
    for (const id of ['size', 'kind', 'material']) {
      const drawn = r.layout.elements.find((e) => e.id === id)!;
      expect(boxOf(doc, id)).toEqual(drawn.box);
      expect(inside(drawn.box, g)).toBe(true);
    }
  });
});

describe('hidden stack children', () => {
  // A vertical vial label (lab/peptide-vial in the template registry): every element in one zone-placed column stack,
  // optional lines shown by visibleIf, a nested row whose big number is a field.
  const vial: Template = {
    schema: 'p1l-template/1', id: 'test/vial', name: 'Vial',
    media: { size: '30x50', orientation: 'landscape', margin: 12 }, layout: 'layouts/full',
    fields: [
      { id: 'peptide', label: 'Peptide', type: 'multiline' }, { id: 'dose', label: 'Dose', type: 'text' },
      { id: 'per_dose', label: 'Per injection', type: 'multiline' }, { id: 'mix', label: 'Mix', type: 'text' },
    ],
    elements: [{ id: 'stack', type: 'group', zone: 'body', stack: { direction: 'column', gap: 4, align: 'stretch' }, children: [
      { id: 'peptide', type: 'text', h: 88, text: '{peptide}', size: 34, fit: 'shrink', wrap: true, maxLines: 3 },
      { id: 'rule1', type: 'rect', h: 4, fill: 'black' },
      { id: 'dose_row', type: 'group', h: 78, stack: { direction: 'row', gap: 6, align: 'end' }, children: [
        { id: 'dose', type: 'text', grow: 1, text: '{dose}', size: 105, fit: 'fill', maxLines: 1 },
        { id: 'unit', type: 'text', w: 50, h: 20, text: 'UNITS', size: 15 },
      ] },
      { id: 'rule2', type: 'rect', h: 2, fill: 'black' },
      { id: 'per_label', type: 'text', h: 18, text: 'PER INJECTION', size: 18, visibleIf: 'per_dose' },
      { id: 'per_dose', type: 'text', h: 98, text: '{per_dose}', size: 22, fit: 'shrink', wrap: true, maxLines: 4, visibleIf: 'per_dose' },
      { id: 'mix', type: 'text', h: 20, text: '{mix}', size: 18, visibleIf: 'mix' },
      { id: 'spacer', type: 'group', grow: 1, children: [] },
    ] }],
  };
  const filled = { peptide: 'BPC-157\nTB-500', dose: '10', per_dose: '250 mcg BPC-157\n250 mcg TB-500', mix: '5 mg + 2 mL BAC' };
  const draw = (doc: Template, values: Record<string, string>) =>
    render(doc, values, { ...libraryLookups, canvasFactory: nodeCanvasFactory(), fonts: nodeFontResolver, mode: 'print' });

  it('selects a hidden child where it prints once its field is filled', async () => {
    const doc = structuredClone(vial);
    setDrawnLayout(doc, (await draw(doc, {})).layout); // the designer draws with no values: these children are hidden
    const printed = (await draw(vial, filled)).layout;
    for (const id of ['peptide', 'per_label', 'per_dose', 'mix']) {
      expect(boxOf(doc, id), id).toEqual(printed.elements.find((e) => e.id === id)!.box);
    }
    // The empty big number gets its slot in the row (its height comes from its own text, so only the slot is fixed).
    expect(boxOf(doc, 'dose')).toMatchObject({ x: 12, w: 216 - 50 - 6 });
    expect(inside(boxOf(doc, 'dose')!, boxOf(doc, 'dose_row')!)).toBe(true);
  });

  it('shown children take the drawn boxes', async () => {
    const doc: Template = {
      ...structuredClone(vial),
      fields: vial.fields!.map((f) => (f.type === 'text' || f.type === 'multiline' ? { ...f, default: filled[f.id as keyof typeof filled] } : f)),
    };
    const r = await draw(doc, {});
    setDrawnLayout(doc, r.layout);
    for (const e of r.layout.elements) expect(boxOf(doc, e.id), e.id).toEqual(e.box);
  });
});
