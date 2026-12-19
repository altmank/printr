import { afterEach, describe, expect, it, vi } from 'vitest';
import { copySelection, parse, pasteFromClipboard, pasteText, serialize } from './clipboard';
import { boxOf } from './geometry';
import { createEditorStore } from './store';
import { fixtureDoc } from './testing';
import { findElement } from './tree';

describe('clipboard', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('serialize writes label coordinates: zone and group placement resolved, draw order, zones skipped', () => {
    const d = fixtureDoc();
    const text = serialize(d, ['c2', 'zone:z', 'zl', 'a']);
    const data = JSON.parse(text) as { p1l: string; elements: unknown[] };
    expect(data.p1l).toBe('elements/1');
    expect(data.elements).toEqual([
      { id: 'a', type: 'rect', x: 10, y: 10, w: 50, h: 30 },
      { id: 'zl', type: 'rect', x: 170, y: 140, w: 60, h: 20 },
      { id: 'c2', type: 'ellipse', x: 230, y: 20, w: 20, h: 20 },
    ]);
  });

  it('a selected group carries its children; parse round-trips', () => {
    const d = fixtureDoc();
    const els = parse(serialize(d, ['g', 'c1', 'l']));
    expect(els).toEqual([findElement(d, 'l'), findElement(d, 'g')]);
  });

  it('parse rejects other text and invalid elements', () => {
    expect(parse('hello')).toBeNull();
    expect(parse('{"p1l":"other","elements":[]}')).toBeNull();
    expect(parse('{"p1l":"elements/1","elements":[{"id":"x","type":"rect","bogus":1}]}')).toBeNull();
    expect(parse('{"p1l":"elements/1","elements":[]}')).toEqual([]);
  });

  it('pasteText: fresh ids, selected, one undo step; +8 per paste on the same spot', () => {
    const s = createEditorStore(fixtureDoc());
    const text = serialize(s.getState().doc, ['a', 'g']);
    expect(pasteText(s, text)).toBe(true);
    expect(s.getState().selection).toEqual(['a1', 'g1']);
    expect(s.getState().undoLabel).toBe('Paste');
    expect(boxOf(s.getState().doc, 'a1')).toEqual({ x: 18, y: 18, w: 50, h: 30 });
    const g1 = findElement(s.getState().doc, 'g1');
    expect(g1?.type === 'group' && g1.children.map((c) => c.id)).toEqual(['c3', 'c4']);
    pasteText(s, text);
    expect(boxOf(s.getState().doc, 'a2')).toEqual({ x: 26, y: 26, w: 50, h: 30 });
    s.undo();
    s.undo();
    expect(s.getState().doc).toEqual(fixtureDoc());
    expect(pasteText(s, 'not json')).toBe(false);
  });

  it('pastes in place into another document', () => {
    const text = serialize(fixtureDoc(), ['b']);
    const s = createEditorStore({ ...fixtureDoc(), elements: [] });
    pasteText(s, text);
    expect(boxOf(s.getState().doc, 'b')).toEqual({ x: 100, y: 10, w: 40, h: 40 });
  });

  it('copySelection writes the serialized selection to the system clipboard', async () => {
    const writeText = vi.fn(async (_: string) => {});
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const s = createEditorStore(fixtureDoc());
    await copySelection(s);
    expect(writeText).not.toHaveBeenCalled();
    s.setUi({ selection: ['b'] });
    await copySelection(s);
    expect(writeText).toHaveBeenCalledWith(serialize(s.getState().doc, ['b']));
  });

  it('paste falls back to the last copy when the clipboard cannot be read (Android WebView)', async () => {
    vi.stubGlobal('navigator', {
      clipboard: { writeText: async () => {}, readText: async () => Promise.reject(new Error('Read permission denied.')) },
    });
    const s = createEditorStore(fixtureDoc());
    s.setUi({ selection: ['b'] });
    await copySelection(s);
    const before = s.getState().doc.elements.length;
    expect(await pasteFromClipboard(s)).toBe(true);
    expect(s.getState().doc.elements.length).toBe(before + 1);
  });
});
