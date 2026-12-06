import { describe, expect, it } from 'vitest';
import type { Element, Template } from '@p1l/core';
import {
  parseInsertKind,
  addElements, addField, addZone, align, deleteSelection, distribute, duplicateSelection, group, insertComponent,
  insertElement, insertIcon, insertImage, moveBy, moveField, moveLayer, removeField, removeZone, rename, reorder, rotate,
  select, selectAll, setBox, setHidden, setLocked, setMedia, ungroup, update, updateField,
} from './commands';
import { boxOf, footprintOf, labelSize } from './geometry';
import { createEditorStore, type EditorStore } from './store';
import { fixtureDoc } from './testing';
import { findElement, locate } from './tree';

const make = (doc: Template = fixtureDoc(), now = () => 0): EditorStore => createEditorStore(doc, {}, now);
const doc = (s: EditorStore) => s.getState().doc;
const box = (s: EditorStore, id: string) => boxOf(doc(s), id);
const el = (s: EditorStore, id: string) => findElement(doc(s), id) as Record<string, unknown> & Element;
const order = (s: EditorStore) => doc(s).elements.map((e) => e.id);
const selected = (s: EditorStore, ids: string[]) => s.setUi({ selection: ids });

/** Undo once and check the document is back to the original. */
function undoRestores(s: EditorStore, original: Template): void {
  expect(s.getState().canUndo).toBe(true);
  s.undo();
  expect(doc(s)).toEqual(original);
  expect(s.getState().canUndo).toBe(false);
}

describe('parseInsertKind', () => {
  it('accepts element kinds and known shapes only', () => {
    expect(parseInsertKind('text')).toBe('text');
    expect(parseInsertKind('shape:arrow')).toBe('shape:arrow');
    expect(parseInsertKind('shape:blob')).toBeUndefined();
    expect(parseInsertKind('group')).toBeUndefined();
    expect(parseInsertKind('')).toBeUndefined();
  });
});

describe('insert', () => {
  it('keeps an element dropped near the edge on the label', () => {
    const st = createEditorStore(fixtureDoc());
    const id = insertElement(st, 'rect', { x: 2, y: 1000 });
    const box = boxOf(st.getState().doc, id);
    const { h } = labelSize(st.getState().doc);
    expect(box?.x).toBe(0);
    expect((box?.y ?? 0) + (box?.h ?? 0)).toBe(h);
  });

  it('insertElement: defaults, centred at the label centre, selected, one undo step', () => {
    const s = make();
    const id = insertElement(s, 'text');
    expect(el(s, id)).toMatchObject({ type: 'text', text: 'Text', size: 32, fit: 'shrink' });
    const b = box(s, id)!;
    expect(b.x + b.w / 2).toBe(192);
    expect(b.y + b.h / 2).toBe(120);
    expect(s.getState().selection).toEqual([id]);
    expect(s.getState().undoLabel).toBe('Add text');
    undoRestores(s, fixtureDoc());
  });

  it('insertElement: every kind, at a point', () => {
    const s = make();
    for (const k of ['rect', 'ellipse', 'qr', 'barcode', 'shape:arrow', 'shape:star'] as const) {
      const id = insertElement(s, k, { x: 100, y: 100 });
      const b = box(s, id)!;
      expect([b.x + b.w / 2, b.y + b.h / 2]).toEqual([100, 100]);
    }
    const line = insertElement(s, 'line', { x: 100, y: 50 });
    expect(el(s, line)).toMatchObject({ type: 'line', y1: 50, y2: 50, x1: 23, x2: 177 });
    const zone = insertElement(s, 'zone');
    expect(zone).toBe('zone:zone1');
    expect(box(s, zone)).toEqual({ x: 96, y: 60, w: 192, h: 120 });
    expect(s.getState().selection).toEqual(['zone:zone1']);
  });

  it('insertIcon, insertImage (fit 60 %, keep aspect), insertComponent', () => {
    const s = make();
    const icon = insertIcon(s, 'lucide:flame');
    expect(el(s, icon)).toMatchObject({ type: 'icon', icon: 'lucide:flame', w: 64, h: 64 });
    const img = insertImage(s, { src: 'data:image/png;base64,AA', dither: 'atkinson' }, { w: 1000, h: 500 });
    expect(el(s, img)).toMatchObject({ type: 'image', dither: 'atkinson', w: 230, h: 115 });
    const comp = insertComponent(s, 'pipes/flow-arrow', { w: 120, h: 40 }, { x: 60, y: 20 });
    expect(el(s, comp)).toMatchObject({ type: 'component', ref: 'pipes/flow-arrow', x: 0, y: 0, w: 120, h: 40 });
    expect(comp).toBe('flow-arrow1');
  });

  it('addElements re-uniques ids, descendants included, and selects them', () => {
    const s = make();
    const ids = addElements(s, [
      { id: 'a', type: 'rect', x: 0, y: 0, w: 5, h: 5 },
      { id: 'fresh', type: 'group', children: [{ id: 'c1', type: 'rect', w: 1, h: 1 }] },
    ]);
    expect(ids).toEqual(['a1', 'fresh']);
    const g = el(s, 'fresh');
    expect(g.type === 'group' && g.children[0]?.id).toBe('c3');
    expect(s.getState().selection).toEqual(['a1', 'fresh']);
  });
});

describe('delete / duplicate', () => {
  it('deleteSelection skips locked, clears selection, one undo step', () => {
    const s = make();
    selected(s, ['a', 'c1', 'lk']);
    deleteSelection(s);
    expect(order(s)).toEqual(['b', 'zl', 'zf', 'l', 'g', 'lk']);
    expect(findElement(doc(s), 'c1')).toBeUndefined();
    expect(s.getState().selection).toEqual([]);
    expect(s.getState().undoLabel).toBe('Delete 2 elements');
    undoRestores(s, fixtureDoc());
  });

  it('deleting a zone keeps its elements where they are, as absolute boxes', () => {
    const s = make();
    const before = { zl: box(s, 'zl'), zf: box(s, 'zf') };
    selected(s, ['zone:z']);
    deleteSelection(s);
    expect(doc(s).zones).toEqual([]);
    expect(el(s, 'zl').zone).toBeUndefined();
    expect(box(s, 'zl')).toEqual(before.zl);
    expect(box(s, 'zf')).toEqual(before.zf);
    undoRestores(s, fixtureDoc());
  });

  it('duplicateSelection: offset copies after the originals, fresh ids for groups, copies selected', () => {
    const s = make();
    selected(s, ['a', 'g', 'zone:z']);
    duplicateSelection(s);
    expect(order(s)).toEqual(['a', 'a1', 'b', 'zl', 'zf', 'l', 'g', 'g1', 'lk']);
    expect(box(s, 'a1')).toEqual({ x: 18, y: 18, w: 50, h: 30 });
    const g1 = el(s, 'g1');
    expect(g1.type === 'group' && g1.children.map((c) => c.id)).toEqual(['c3', 'c4']);
    expect(box(s, 'zone:z1')).toEqual({ x: 108, y: 108, w: 200, h: 100 });
    expect(s.getState().selection).toEqual(['a1', 'g1', 'zone:z1']);
    undoRestores(s, fixtureDoc());
  });
});

describe('moveBy', () => {
  it('moves absolute boxes, lines, zone-placed nudges and group children; skips locked', () => {
    const s = make();
    moveBy(s, ['a', 'l', 'zl', 'c2', 'lk'], 5, -5);
    expect(box(s, 'a')).toEqual({ x: 15, y: 5, w: 50, h: 30 });
    expect(el(s, 'l')).toMatchObject({ x1: 25, y1: 195, x2: 125, y2: 195 });
    expect(el(s, 'zl')).toMatchObject({ x: 5, y: -5, zone: 'z' });
    expect(box(s, 'zl')).toEqual({ x: 175, y: 135, w: 60, h: 20 });
    expect(box(s, 'c2')).toEqual({ x: 235, y: 15, w: 20, h: 20 });
    expect(box(s, 'lk')).toEqual({ x: 300, y: 150, w: 30, h: 30 });
    expect(s.getState().undoLabel).toBe('Move');
    undoRestores(s, fixtureDoc());
  });

  it('moving a zone carries its elements once; children of a moving group are not moved twice', () => {
    const s = make();
    moveBy(s, ['zone:z', 'zl', 'g', 'c1'], 10, 10);
    expect(box(s, 'zone:z')).toEqual({ x: 110, y: 110, w: 200, h: 100 });
    expect(box(s, 'zl')).toEqual({ x: 180, y: 150, w: 60, h: 20 });
    expect(box(s, 'c1')).toEqual({ x: 210, y: 20, w: 20, h: 20 });
  });

  it('coalesces a drag into one undo step', () => {
    let t = 0;
    const s = make(fixtureDoc(), () => t);
    for (let i = 0; i < 10; i++) {
      moveBy(s, ['a'], 1, 2, { coalesce: 'drag' });
      t += 16;
    }
    s.endBurst();
    expect(box(s, 'a')).toEqual({ x: 20, y: 30, w: 50, h: 30 });
    undoRestores(s, fixtureDoc());
  });

  it('keeps percent and inset units of zones', () => {
    const d: Template = {
      ...fixtureDoc(),
      zones: [{ id: 'p', x: '10%', y: 0, w: '50%', h: 100 }, { id: 'r', x: 10, right: 10, y: 0, h: 50 }],
      elements: [],
    };
    const s = make(d);
    moveBy(s, ['zone:p', 'zone:r'], 38.4, 0);
    expect(doc(s).zones?.[0]).toMatchObject({ x: '20%', w: '50%' });
    expect(doc(s).zones?.[1]?.x).toBeCloseTo(48.4);
    expect(doc(s).zones?.[1]?.right).toBeCloseTo(-28.4);
    expect(doc(s).zones?.[1]?.w).toBeUndefined();
  });
});

describe('setBox', () => {
  it('absolute, zone-anchored, group child and zone boxes land exactly', () => {
    const s = make();
    setBox(s, 'a', { x: 0, y: 5, w: 70, h: 20 });
    expect(box(s, 'a')).toEqual({ x: 0, y: 5, w: 70, h: 20 });
    setBox(s, 'zl', { x: 120, y: 115, w: 80, h: 30 });
    expect(box(s, 'zl')).toEqual({ x: 120, y: 115, w: 80, h: 30 });
    expect(el(s, 'zl')).toMatchObject({ zone: 'z', x: -40, y: -20, w: 80, h: 30 });
    setBox(s, 'zf', { x: 110, y: 110, w: 100, h: 40 });
    expect(box(s, 'zf')).toEqual({ x: 110, y: 110, w: 100, h: 40 });
    setBox(s, 'c2', { x: 240, y: 15, w: 30, h: 25 });
    expect(box(s, 'c2')).toEqual({ x: 240, y: 15, w: 30, h: 25 });
    setBox(s, 'zone:z', { x: 90, y: 90, w: 220, h: 120 });
    expect(box(s, 'zone:z')).toEqual({ x: 90, y: 90, w: 220, h: 120 });
    expect(s.getState().undoLabel).toBe('Resize zone');
  });

  it('lines map their endpoints proportionally', () => {
    const s = make();
    setBox(s, 'l', { x: 9, y: 199, w: 202, h: 2 });
    expect(el(s, 'l')).toMatchObject({ x1: 10, x2: 210, y1: 200, y2: 200 });
    expect(box(s, 'l')).toEqual({ x: 9, y: 199, w: 202, h: 2 });
  });

  it('groups scale their children', () => {
    const s = make();
    setBox(s, 'g', { x: 100, y: 100, w: 100, h: 60 });
    expect(box(s, 'g')).toEqual({ x: 100, y: 100, w: 100, h: 60 });
    expect(box(s, 'c2')).toEqual({ x: 160, y: 120, w: 40, h: 40 });
  });

  it('coalesces a resize drag; ignores locked', () => {
    const s = make();
    setBox(s, 'a', { x: 10, y: 10, w: 60, h: 30 }, { coalesce: 'r' });
    setBox(s, 'a', { x: 10, y: 10, w: 70, h: 30 }, { coalesce: 'r' });
    setBox(s, 'lk', { x: 0, y: 0, w: 1, h: 1 });
    expect(box(s, 'lk')).toEqual({ x: 300, y: 150, w: 30, h: 30 });
    undoRestores(s, fixtureDoc());
  });
});

describe('update / rename / lock / hide', () => {
  it('update merges and deletes keys on elements and zones', () => {
    const s = make();
    update(s, ['a', 'b'], { fill: 'black', stroke: 4 });
    update(s, ['a'], { stroke: undefined }, { label: 'Stroke' });
    update(s, ['zone:z'], { padding: 0, name: 'Body' });
    expect(el(s, 'a')).toMatchObject({ fill: 'black' });
    expect('stroke' in el(s, 'a')).toBe(false);
    expect(el(s, 'b')).toMatchObject({ fill: 'black', stroke: 4 });
    expect(doc(s).zones?.[0]).toMatchObject({ padding: 0, name: 'Body' });
    s.undo();
    expect(s.getState().undoLabel).toBe('Stroke');
  });

  it('update coalesces typing into one step', () => {
    let t = 0;
    const s = make(fixtureDoc(), () => t);
    for (const text of ['F', 'Fo', 'Foo']) {
      update(s, ['zf'], { text }, { coalesce: 'text:zf' });
      t += 100;
    }
    expect(el(s, 'zf')).toMatchObject({ text: 'Foo' });
    undoRestores(s, fixtureDoc());
  });

  it('rename, setLocked, setHidden', () => {
    const s = make();
    rename(s, 'a', 'Box');
    expect(el(s, 'a').name).toBe('Box');
    rename(s, 'a', '  ');
    expect('name' in el(s, 'a')).toBe(false);
    setLocked(s, ['a', 'zone:z'], true);
    expect(el(s, 'a').locked).toBe(true);
    setLocked(s, ['a'], false);
    expect('locked' in el(s, 'a')).toBe(false);
    setHidden(s, ['b'], true);
    expect(el(s, 'b').hidden).toBe(true);
    expect(s.getState().undoLabel).toBe('Hide');
    setHidden(s, ['b'], false);
    expect('hidden' in el(s, 'b')).toBe(false);
  });
});

describe('group / ungroup', () => {
  it('round-trip keeps every laid-out box; group keeps the z position', () => {
    const s = make();
    const ids = ['a', 'zl', 'l'];
    const before = ids.map((id) => box(s, id));
    selected(s, ids);
    group(s);
    expect(order(s)).toEqual(['b', 'zf', 'group1', 'g', 'lk']);
    expect(s.getState().selection).toEqual(['group1']);
    expect(box(s, 'group1')).toEqual({ x: 10, y: 10, w: 220, h: 191 });
    expect(ids.map((id) => box(s, id))).toEqual(before);
    expect(locate(doc(s), 'zl')?.parentId).toBe('group1');
    ungroup(s);
    expect(order(s)).toEqual(['b', 'zf', 'a', 'zl', 'l', 'g', 'lk']);
    expect(ids.map((id) => box(s, id))).toEqual(before);
    expect(s.getState().selection).toEqual(ids);
    s.undo();
    s.undo();
    expect(doc(s)).toEqual(fixtureDoc());
  });

  it('groups inside a group are relative to the parent group', () => {
    const s = make();
    const before = [box(s, 'c1'), box(s, 'c2')];
    selected(s, ['c1', 'c2']);
    group(s);
    expect(locate(doc(s), 'group1')?.parentId).toBe('g');
    expect([box(s, 'c1'), box(s, 'c2')]).toEqual(before);
  });

  it('needs ≥2 siblings', () => {
    const s = make();
    selected(s, ['a', 'c1']);
    group(s);
    selected(s, ['a']);
    group(s);
    expect(s.getState().canUndo).toBe(false);
  });
});

describe('align / distribute', () => {
  it('several → selection bounds; locked stays', () => {
    const s = make();
    selected(s, ['a', 'b', 'lk']);
    align(s, 'left');
    expect(box(s, 'b')?.x).toBe(10);
    expect(box(s, 'lk')?.x).toBe(300);
    expect(s.getState().undoLabel).toBe('Align left');
    align(s, 'bottom');
    expect(box(s, 'a')?.y).toBe(150);
  });

  it('one → the safe box, zone-placed and zones too', () => {
    const s = make();
    selected(s, ['b']);
    align(s, 'left');
    expect(box(s, 'b')?.x).toBe(12);
    selected(s, ['zl']);
    align(s, 'right');
    expect(box(s, 'zl')).toEqual({ x: 312, y: 140, w: 60, h: 20 });
    selected(s, ['zone:z']);
    align(s, 'vcenter');
    expect(box(s, 'zone:z')?.y).toBe(70);
    align(s, 'hcenter');
    expect(box(s, 'zone:z')?.x).toBe(92);
  });

  it('distribute equal gaps, keeping the outermost', () => {
    const s = make();
    selected(s, ['a', 'g', 'b']);
    distribute(s, 'h');
    expect(box(s, 'b')?.x).toBe(110);
    expect(box(s, 'a')?.x).toBe(10);
    expect(box(s, 'g')?.x).toBe(200);
    selected(s, ['a', 'b']);
    distribute(s, 'v');
    expect(s.getState().undoLabel).toBe('Distribute horizontally');
  });
});

describe('order / layers / rotation', () => {
  it('reorder forward, backward, front, back', () => {
    const s = make();
    selected(s, ['b']);
    reorder(s, 'forward');
    expect(order(s).slice(0, 3)).toEqual(['a', 'zl', 'b']);
    reorder(s, 'back');
    expect(order(s)[0]).toBe('b');
    reorder(s, 'front');
    expect(order(s).at(-1)).toBe('b');
    reorder(s, 'backward');
    expect(order(s).slice(-2)).toEqual(['b', 'lk']);
    selected(s, ['c2']);
    reorder(s, 'back');
    const g = el(s, 'g');
    expect(g.type === 'group' && g.children.map((c) => c.id)).toEqual(['c2', 'c1']);
  });

  it('reorder several keeps their relative order', () => {
    const s = make();
    selected(s, ['a', 'b']);
    reorder(s, 'forward');
    expect(order(s).slice(0, 3)).toEqual(['zl', 'a', 'b']);
  });

  it('moveLayer in and out of groups keeps the label box; refuses cycles', () => {
    const s = make();
    moveLayer(s, 'a', 'g', 0);
    expect(locate(doc(s), 'a')).toMatchObject({ parentId: 'g', index: 0 });
    expect(box(s, 'a')).toEqual({ x: 10, y: 10, w: 50, h: 30 });
    moveLayer(s, 'c2', null, 0);
    expect(order(s)[0]).toBe('c2');
    expect(box(s, 'c2')).toEqual({ x: 230, y: 20, w: 20, h: 20 });
    moveLayer(s, 'zl', 'g', 1);
    expect(box(s, 'zl')).toEqual({ x: 170, y: 140, w: 60, h: 20 });
    expect(el(s, 'zl').zone).toBeUndefined();
    const steps = 3;
    moveLayer(s, 'g', 'g', 0);
    moveLayer(s, 'g', 'c1', 0);
    let n = 0;
    while (s.getState().canUndo) {
      s.undo();
      n++;
    }
    expect(n).toBe(steps);
    expect(doc(s)).toEqual(fixtureDoc());
  });

  it('rotate turns elements about their centre (box kept) and normalises the angle', () => {
    const s = make();
    rotate(s, ['a', 'lk'], 90);
    expect(box(s, 'a')).toEqual({ x: 10, y: 10, w: 50, h: 30 });
    expect(footprintOf(doc(s), 'a')).toEqual({ x: 20, y: 0, w: 30, h: 50 });
    expect(el(s, 'a').rotation).toBe(90);
    expect(el(s, 'lk').rotation).toBeUndefined();
    rotate(s, ['a'], -90);
    expect(box(s, 'a')).toEqual({ x: 10, y: 10, w: 50, h: 30 });
    expect('rotation' in el(s, 'a')).toBe(false);
    rotate(s, ['a'], -90);
    expect(el(s, 'a').rotation).toBe(270);
    rotate(s, ['b'], 180);
    expect(el(s, 'b').rotation).toBe(180);
    expect(box(s, 'b')).toEqual({ x: 100, y: 10, w: 40, h: 40 });
  });

  it('rotate turns lines about their midpoint', () => {
    const s = make();
    rotate(s, ['l'], 90);
    expect(el(s, 'l')).toMatchObject({ x1: 70, y1: 150, x2: 70, y2: 250 });
    rotate(s, ['l'], 180);
    expect(el(s, 'l')).toMatchObject({ x1: 70, y1: 250, x2: 70, y2: 150 });
  });
});

describe('setMedia', () => {
  it('30x50 → 50x80 keeps sizes and centres vertically; one undo step', () => {
    const s = make();
    setMedia(s, '50x80');
    expect(doc(s).media).toEqual({ size: '50x80', margin: 12 });
    expect(box(s, 'a')).toEqual({ x: 10, y: 202, w: 50, h: 30 });
    expect(box(s, 'zone:z')).toEqual({ x: 100, y: 292, w: 200, h: 100 });
    expect(box(s, 'zl')).toEqual({ x: 170, y: 332, w: 60, h: 20 });
    expect(box(s, 'c2')).toEqual({ x: 230, y: 212, w: 20, h: 20 });
    expect(el(s, 'l')).toMatchObject({ y1: 392, y2: 392 });
    undoRestores(s, fixtureDoc());
  });

  it('50x80 → 30x50 scales positions, sizes, text and zones uniformly and centres', () => {
    const d: Template = {
      ...fixtureDoc(),
      media: { size: '50x80' },
      zones: [{ id: 'z', x: 0, y: 0, w: 384, h: 312, padding: 26 }],
      elements: [
        { id: 'full', type: 'rect', x: 0, y: 0, w: 384, h: 624 },
        { id: 't', type: 'text', text: 'Hi', zone: 'z', size: 52 },
        { id: 'u', type: 'text', text: 'Default size', x: 0, y: 0, w: 10, h: 10 },
      ],
    };
    const s = make(d);
    setMedia(s, '30x50');
    expect(box(s, 'full')).toEqual({ x: 118, y: 0, w: 148, h: 240 });
    expect(box(s, 'zone:z')).toEqual({ x: 118, y: 0, w: 148, h: 120 });
    expect(el(s, 't').size).toBe(20);
    expect(el(s, 'u').size).toBe(12);
    expect(doc(s).zones?.[0]?.padding).toBe(10);
  });

  it('custom sizes from a media object', () => {
    const s = make();
    setMedia(s, { size: 'custom', widthMm: 40, lengthMm: 60, margin: 12 });
    const { w, h } = labelSize(doc(s));
    expect(w).toBe(320);
    const k = Math.min(320 / 384, h / 240);
    expect(box(s, 'a')).toEqual({
      x: Math.round((320 - 384 * k) / 2 + 10 * k), y: Math.round((h - 240 * k) / 2 + 10 * k), w: Math.round(50 * k), h: Math.round(30 * k),
    });
    setMedia(s, { size: 'custom', widthMm: 40, lengthMm: 60, margin: 12 });
    s.undo();
    expect(doc(s)).toEqual(fixtureDoc());
  });
});

describe('selection', () => {
  it('selectAll picks visible, unlocked top-level elements without history', () => {
    const s = make();
    selectAll(s);
    expect(s.getState().selection).toEqual(['a', 'b', 'zl', 'zf', 'l', 'g']);
    expect(s.getState().canUndo).toBe(false);
  });

  it('select replace / add / toggle', () => {
    const s = make();
    select(s, ['a']);
    select(s, ['b', 'a'], 'add');
    expect(s.getState().selection).toEqual(['a', 'b']);
    select(s, ['a', 'c1'], 'toggle');
    expect(s.getState().selection).toEqual(['b', 'c1']);
    select(s, ['zone:z']);
    expect(s.getState().selection).toEqual(['zone:z']);
  });
});

describe('fields and zones', () => {
  it('add, update, move, remove fields', () => {
    const s = make();
    const f1 = addField(s, 'choice');
    const f2 = addField(s, 'date');
    expect(doc(s).fields).toEqual([
      { id: 'field1', type: 'choice', label: 'Field 1', options: ['Option 1'] },
      { id: 'field2', type: 'date', label: 'Field 2', default: 'today' },
    ]);
    updateField(s, f1, { label: 'Size', required: true });
    expect(doc(s).fields?.[0]).toMatchObject({ label: 'Size', required: true });
    moveField(s, f2, 0);
    expect(doc(s).fields?.map((f) => f.id)).toEqual([f2, f1]);
    removeField(s, f2);
    expect(doc(s).fields?.map((f) => f.id)).toEqual([f1]);
    expect(s.getState().undoLabel).toBe('Remove field');
  });

  it('addZone selects it; removeZone un-zones its elements in place', () => {
    const s = make();
    const id = addZone(s);
    expect(id).toBe('zone1');
    expect(s.getState().selection).toEqual(['zone:zone1']);
    expect(doc(s).zones?.[1]).toEqual({ id: 'zone1', name: 'Zone 2', x: 96, y: 60, w: 192, h: 120 });
    const zf = box(s, 'zf');
    removeZone(s, 'z');
    expect(doc(s).zones?.map((z) => z.id)).toEqual(['zone1']);
    expect(box(s, 'zf')).toEqual(zf);
    expect(el(s, 'zf')).toMatchObject({ x: 110, y: 110, w: 180, h: 80 });
    expect(s.getState().undoLabel).toBe('Delete zone');
  });
});

describe('whole dots', () => {
  const isWhole = (e: Record<string, unknown>, keys: readonly string[]) => keys.every((k) => e[k] === undefined || Number.isInteger(e[k]));
  const XYWH = ['x', 'y', 'w', 'h'] as const;

  it('setBox rounds fractional targets (snapped centres, rotated resizes) to whole dots', () => {
    const s = make();
    setBox(s, 'a', { x: 10.5, y: 4.63, w: 50.4, h: 29.7 });
    expect(box(s, 'a')).toEqual({ x: 11, y: 5, w: 50, h: 29 });
    expect(isWhole(el(s, 'a'), XYWH)).toBe(true);
  });

  it('line resizes keep whole-dot endpoints; group scaling keeps whole-dot children', () => {
    const s = make();
    setBox(s, 'l', { x: 19, y: 199, w: 75, h: 2 });
    expect(isWhole(el(s, 'l'), ['x1', 'y1', 'x2', 'y2'])).toBe(true);
    setBox(s, 'g', { x: 200, y: 10, w: 37, h: 23 });
    expect(isWhole(el(s, 'c1'), XYWH)).toBe(true);
    expect(isWhole(el(s, 'c2'), XYWH)).toBe(true);
  });

  it('moves by fractional offsets (inspector, align centre, distribute) land on whole dots', () => {
    const s = make();
    moveBy(s, ['a', 'l'], 0.5, 2.4);
    expect(isWhole(el(s, 'a'), XYWH)).toBe(true);
    expect(isWhole(el(s, 'l'), ['x1', 'y1', 'x2', 'y2'])).toBe(true);
    selected(s, ['b']);
    setBox(s, 'b', { x: 100, y: 10, w: 41, h: 41 });
    align(s, 'hcenter');
    expect(isWhole(el(s, 'b'), XYWH)).toBe(true);
  });

  it('a quarter turn of an odd-length line keeps whole-dot ends', () => {
    const s = make();
    update(s, ['l'], { x2: 121 });
    rotate(s, ['l'], 90);
    expect(isWhole(el(s, 'l'), ['x1', 'y1', 'x2', 'y2'])).toBe(true);
  });
});
