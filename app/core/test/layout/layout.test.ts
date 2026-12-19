import { describe, expect, it } from 'vitest';
import { anchorBox, layout } from '../../src/layout/layout.ts';
import { orientFor } from '../../src/schema/media.ts';
import type { Component, Template } from '../../src/schema/template.ts';
import { parseComponent, parseTemplate } from '../../src/schema/validate.ts';

const now = new Date(2026, 11, 5);
const base = (elements: Template['elements'], extra: Partial<Template> = {}): Template => ({
  schema: 'p1l-template/1', id: 't', name: 'T', media: { size: '30x50' }, elements, ...extra,
});
const byId = (r: ReturnType<typeof layout>, id: string) => r.elements.find((e) => e.id === id)!;

describe('layout', () => {
  it('places absolute elements and reports media', () => {
    const r = layout(base([{ id: 'a', type: 'rect', x: 10, y: 20, w: 30, h: 40 }]));
    expect(r.media).toMatchObject({ width: 384, height: 240 });
    expect(byId(r, 'a').box).toEqual({ x: 10, y: 20, w: 30, h: 40 });
  });

  it('fills zones minus padding and anchors smaller boxes', () => {
    const r = layout(base([
      { id: 'fill', type: 'rect', zone: 'z' },
      { id: 'small', type: 'rect', zone: 'z', w: 20, h: 10, anchor: 'bottom-right' },
    ], { zones: [{ id: 'z', x: 100, y: 50, w: 200, h: 100, padding: 10 }] }));
    expect(byId(r, 'fill').box).toEqual({ x: 110, y: 60, w: 180, h: 80 });
    expect(byId(r, 'small').box).toEqual({ x: 270, y: 130, w: 20, h: 10 });
  });

  it('anchorBox centres by default', () => {
    expect(anchorBox({ x: 0, y: 0, w: 100, h: 50 }, 20, 10)).toEqual({ x: 40, y: 20, w: 20, h: 10 });
  });

  it('flows a column stack, collapsing empty text and hidden elements', () => {
    const t = base([
      { id: 'a', type: 'rect', zone: 's', h: 40 },
      { id: 'b', type: 'text', zone: 's', text: '{note}', h: 30 },
      { id: 'c', type: 'rect', zone: 's', h: 20, visibleIf: 'flag' },
      { id: 'd', type: 'rect', zone: 's', grow: 1 },
    ], {
      fields: [{ id: 'note', label: 'N', type: 'text' }, { id: 'flag', label: 'F', type: 'boolean' }],
      zones: [{ id: 's', x: 0, y: 0, w: 384, h: 240, stack: { direction: 'column', gap: 10 } }],
    });
    const r = layout(t, {}, { resolve: { now } });
    expect(r.elements.map((e) => e.id)).toEqual(['a', 'd']);
    expect(byId(r, 'a').box).toEqual({ x: 0, y: 0, w: 384, h: 40 });
    expect(byId(r, 'd').box).toEqual({ x: 0, y: 50, w: 384, h: 190 });

    const r2 = layout(t, { note: 'hi', flag: true }, { resolve: { now } });
    expect(r2.elements.map((e) => e.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(byId(r2, 'd').box.y).toBe(40 + 10 + 30 + 10 + 20 + 10);
    expect(byId(r2, 'b').content).toBe('hi');

    const r3 = layout(t, {}, { resolve: { now }, includeHidden: true });
    expect(r3.elements.filter((e) => !e.visible).map((e) => e.id).sort()).toEqual(['b', 'c']);
  });

  it('includeHidden places collapsed stack children where they print when shown, live ones unmoved', () => {
    // A vertical label (landscape 30x50), a zone-placed group stack, visibleIf and empty-text children, a nested row.
    const t = base([
      { id: 'stack', type: 'group', zone: 'body', stack: { direction: 'column', gap: 4 }, children: [
        { id: 'title', type: 'text', text: '{title}', h: 40 },
        { id: 'rule', type: 'rect', h: 4 },
        { id: 'row', type: 'group', h: 30, stack: { direction: 'row', gap: 6 }, children: [
          { id: 'big', type: 'text', text: '{title}', grow: 1 },
          { id: 'unit', type: 'text', text: 'mg', w: 50 },
        ] },
        { id: 'label', type: 'text', text: 'PER', h: 18, visibleIf: 'note' },
        { id: 'note', type: 'text', text: '{note}', h: 60, visibleIf: 'note' },
        { id: 'tail', type: 'rect', h: 10 },
        { id: 'spacer', type: 'group', grow: 1, children: [] },
      ] },
    ], {
      media: { size: '30x50', orientation: 'landscape' },
      fields: [{ id: 'title', label: 'T', type: 'text' }, { id: 'note', label: 'N', type: 'text' }],
      zones: [{ id: 'body', x: 12, y: 12, right: 12, bottom: 12 }],
    });
    const full = layout(t, { title: 'X', note: 'y' }, { resolve: { now } });
    const empty = layout(t, {}, { resolve: { now }, includeHidden: true });
    const shown = layout(t, {}, { resolve: { now } });
    expect(empty.elements.filter((e) => !e.visible).map((e) => e.id).sort()).toEqual(['big', 'label', 'note', 'title']);
    // Every hidden child has the box it prints in when its field is filled.
    for (const id of ['title', 'label', 'note']) expect(byId(empty, id).box).toEqual(byId(full, id).box);
    expect(byId(empty, 'note').box).toEqual({ x: 12, y: 12 + 40 + 4 + 4 + 4 + 30 + 4 + 18 + 4, w: 216, h: 60 });
    // In the row: the collapsed `big` takes its grown width beside `unit`, inside the row.
    const row = byId(empty, 'row').box;
    expect(byId(empty, 'big').box).toMatchObject({ x: row.x, y: row.y, w: 216 - 50 - 6, h: 30 });
    // Live elements sit exactly where the renderer's layout (no hidden ones) puts them.
    for (const e of shown.elements) expect(byId(empty, e.id).box).toEqual(e.box);
    expect(empty.issues).toEqual(shown.issues);
  });

  it('includeHidden places the content of hidden groups (not shown) inside them', () => {
    const t = base([
      { id: 'g', type: 'group', x: 10, y: 20, w: 100, h: 50, visibleIf: 'flag', stack: { direction: 'column', gap: 2 }, children: [
        { id: 'a', type: 'rect', h: 10 },
        { id: 'b', type: 'text', text: '{note}', h: 12 },
      ] },
    ], { fields: [{ id: 'flag', label: 'F', type: 'boolean' }, { id: 'note', label: 'N', type: 'text' }] });
    const r = layout(t, {}, { resolve: { now }, includeHidden: true });
    expect(r.elements.map((e) => [e.id, e.visible, e.box])).toEqual([
      ['g', false, { x: 10, y: 20, w: 100, h: 50 }],
      ['a', false, { x: 10, y: 20, w: 100, h: 10 }],
      ['b', false, { x: 10, y: 32, w: 100, h: 12 }],
    ]);
    expect(layout(t, {}, { resolve: { now } }).elements).toEqual([]);
  });

  it('justifies a row stack', () => {
    const r = layout(base([
      { id: 'g', type: 'group', x: 0, y: 0, w: 300, h: 50, stack: { direction: 'row', justify: 'space-between', align: 'center' },
        children: [{ id: 'a', type: 'rect', w: 50, h: 20 }, { id: 'b', type: 'rect', w: 50, h: 20 }, { id: 'c', type: 'rect', w: 50, h: 20 }] },
    ]));
    expect([byId(r, 'g/a') ?? byId(r, 'a'), byId(r, 'b'), byId(r, 'c')].map((e) => e.box)).toEqual([
      { x: 0, y: 15, w: 50, h: 20 }, { x: 125, y: 15, w: 50, h: 20 }, { x: 250, y: 15, w: 50, h: 20 },
    ]);
    expect(byId(r, 'b').ancestors).toEqual(['g']);
  });

  it('offsets group children by the group origin', () => {
    const r = layout(base([{ id: 'g', type: 'group', x: 100, y: 50, children: [{ id: 'a', type: 'rect', x: 5, y: 6, w: 10, h: 10 }] }]));
    expect(byId(r, 'g').box).toEqual({ x: 100, y: 50, w: 15, h: 16 });
    expect(byId(r, 'a').box).toEqual({ x: 105, y: 56, w: 10, h: 10 });
  });

  it('expands components with params, prefixed ids and stretch', () => {
    const band: Component = {
      schema: 'p1l-component/1', id: 'bands/title', name: 'Band', size: { w: 200, h: 40 }, stretch: 'x',
      params: [{ id: 'title', label: 'T', type: 'text', default: 'X' }],
      elements: [
        { id: 'bg', type: 'rect', x: 0, y: 0, w: 200, h: 40, fill: 'black' },
        { id: 't', type: 'text', text: '{title}', x: 10, y: 0, w: 180, h: 40 },
      ],
    };
    const r = layout(
      base([{ id: 'hdr', type: 'component', ref: 'bands/title', x: 0, y: 0, w: 384, params: { title: '{name|upper}' } }],
        { fields: [{ id: 'name', label: 'N', type: 'text', default: 'flour' }] }),
      {},
      { resolve: { now }, getComponent: (id) => (id === band.id ? band : undefined) },
    );
    expect(byId(r, 'hdr').box).toEqual({ x: 0, y: 0, w: 384, h: 40 });
    const bg = byId(r, 'hdr/bg');
    expect(bg.box).toEqual({ x: 0, y: 0, w: 384, h: 40 });
    expect(bg.owner).toBe('hdr');
    expect(bg.path).toBe('elements[0]');
    expect(byId(r, 'hdr/t').content).toBe('FLOUR');
  });

  it('reports a missing zone and an unloaded component without throwing', () => {
    const r = layout(base([
      { id: 'a', type: 'rect', zone: 'nope' },
      { id: 'c', type: 'component', ref: 'x/y', x: 0, y: 0 },
    ]));
    expect(r.issues.map((i) => i.path)).toEqual(['elements[0].zone', 'elements[1].ref']);
  });

  it('uses the 50x80 media size', () => {
    expect(layout(base([], { media: { size: '50x80' } })).media).toMatchObject({ width: 384, height: 624 });
  });
});

describe('adaptive zones and media', () => {
  const t = (media: object, zones: object[]) => parseTemplate({
    schema: 'p1l-template/1', id: 'z', name: 'Z', media, zones,
    elements: [{ type: 'rect', id: 'r', zone: 'a' }],
  });
  it('right/bottom insets and percentages follow the canvas', () => {
    const r = t({ size: '30x50' }, [{ id: 'a', x: 12, y: '25%', right: 12, bottom: 10 }]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const a = layout(r.value).zones[0]!;
    expect([a.x, a.y, a.w, a.h]).toEqual([12, 60, 360, 170]);
    const b = layout(r.value, {}, { media: { size: '40x60', orientation: 'portrait' } }).zones[0]!;
    expect([b.x, b.y, b.w, b.h]).toEqual([12, 120, 296, 350]);
    // Without an orientation, a wide 30x50 design turns 40x60 stock landscape (480×320).
    const c = layout(r.value, {}, { media: '40x60' });
    expect(c.media).toMatchObject({ key: '40x60', orientation: 'landscape', width: 480, height: 320 });
    expect([c.zones[0]!.x, c.zones[0]!.y, c.zones[0]!.w, c.zones[0]!.h]).toEqual([12, 80, 456, 230]);
  });
  it('orientFor picks the stock orientation closest to the design aspect', () => {
    expect(orientFor('30x50', '40x60')).toEqual({ size: '40x60', orientation: 'landscape' });
    expect(orientFor('50x80', '40x60')).toEqual({ size: '40x60', orientation: 'portrait' });
    expect(orientFor({ widthMm: 50, lengthMm: 80 }, { widthMm: 40, lengthMm: 30 })).toEqual({ widthMm: 40, lengthMm: 30, orientation: 'landscape' });
    expect(orientFor('30x50', { size: '40x60', orientation: 'portrait' })).toEqual({ size: '40x60', orientation: 'portrait' });
    expect(orientFor('30x50', 'nope')).toEqual({ size: 'nope' });
  });
  it('explicit mm media and safe area', () => {
    const r = t({ widthMm: 40, lengthMm: 60, margin: 16 }, [{ id: 'a', x: 0, y: 0, w: '50%', h: '100%' }]);
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    const l = layout(r.value);
    expect([l.media.width, l.media.height]).toEqual([320, 480]);
    expect(l.safe).toEqual({ x: 16, y: 16, w: 288, h: 448 });
    expect(l.zones[0]!.w).toBe(160);
  });
  it('rejects under-specified zones and media', () => {
    expect(t({ size: '30x50' }, [{ id: 'a', x: 0, right: 0, h: 20 }]).ok).toBe(false);
    expect(t({ widthMm: 40 }, [{ id: 'a', x: 0, y: 0, w: 1, h: 1 }]).ok).toBe(false);
    expect(t({ size: 'nope' }, [{ id: 'a', x: 0, y: 0, w: 1, h: 1 }]).ok).toBe(false);
  });
});

describe('ellipse fit', () => {
  it('contain makes a circle of the shorter side, placed by anchor', () => {
    const t = base([
      { id: 'a', type: 'ellipse', x: 10, y: 20, w: 100, h: 40, fit: 'contain' },
      { id: 'b', type: 'ellipse', x: 10, y: 20, w: 100, h: 40, fit: 'contain', anchor: 'right' },
      { id: 'c', type: 'ellipse', x: 10, y: 20, w: 100, h: 40 },
    ]);
    const [a, b, c] = layout(t).elements.map((e) => e.box);
    expect(a).toEqual({ x: 40, y: 20, w: 40, h: 40 });
    expect(b).toEqual({ x: 70, y: 20, w: 40, h: 40 });
    expect(c).toEqual({ x: 10, y: 20, w: 100, h: 40 });
  });
});

describe('component param refs', () => {
  const comp = {
    schema: 'p1l-component/1', id: 'c/badge', name: 'Badge', size: { w: 100, h: 40 },
    params: [{ id: 'weight', label: 'Weight', type: 'number', default: 3 }, { id: 'big', label: 'Big', type: 'number', default: 20 }, { id: 'r', label: 'R', type: 'text', default: 'pill' }],
    elements: [
      { id: 'frame', type: 'rect', x: 0, y: 0, w: 100, h: 40, stroke: '{weight}', radius: '{r}' },
      { id: 'g', type: 'group', x: 0, y: 0, w: 100, h: 40, children: [{ id: 'txt', type: 'text', x: 0, y: 0, w: 100, h: 40, text: 'X', size: '{big}' }] },
    ],
  };

  it('parseComponent accepts refs to declared params and rejects unknown ones', () => {
    expect(parseComponent(comp).ok).toBe(true);
    const bad = parseComponent({ ...comp, elements: [{ id: 'f', type: 'rect', x: 0, y: 0, w: 10, h: 10, stroke: '{nope}' }] });
    expect(bad.ok).toBe(false);
    expect(bad.issues[0]).toMatchObject({ path: 'elements[0].stroke', severity: 'error' });
  });

  it('templates keep plain numbers: a ref in a template element is a schema error', () => {
    const t = { ...base([{ id: 'f', type: 'rect', x: 0, y: 0, w: 10, h: 10, stroke: '{weight}' } as never]) };
    expect(parseTemplate(t).ok).toBe(false);
  });

  it('layout binds refs to instance params (defaults, overrides, nested groups)', () => {
    const c = parseComponent(comp);
    if (!c.ok) throw new Error('component invalid');
    const t = base([{ id: 'b', type: 'component', ref: 'c/badge', x: 0, y: 0, params: { weight: 5 } }]);
    const els = layout(t, {}, { getComponent: () => c.value }).elements;
    const frame = els.find((e) => e.id === 'b/frame')!.element;
    const txt = els.find((e) => e.id === 'b/txt')!.element;
    expect(frame).toMatchObject({ stroke: 5, radius: 'pill' });
    expect(txt).toMatchObject({ size: 20 });
  });

  it('a ref that is not a number falls back to the default with a warning', () => {
    const c = parseComponent(comp);
    if (!c.ok) throw new Error('component invalid');
    const t = base([{ id: 'b', type: 'component', ref: 'c/badge', x: 0, y: 0, params: { weight: 'thick' } }]);
    const r = layout(t, {}, { getComponent: () => c.value });
    expect(r.elements.find((e) => e.id === 'b/frame')!.element).not.toHaveProperty('stroke');
    expect(r.issues.some((i) => i.path.endsWith('[0].stroke') && i.severity === 'warning')).toBe(true);
  });
});
