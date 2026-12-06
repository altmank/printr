import { describe, expect, it } from 'vitest';
import type { Template } from '@p1l/core';
import { COALESCE_MS, createEditorStore } from './store';
import { findElement } from './tree';

const doc = (): Template => ({
  schema: 'p1l-template/1',
  id: 'my/test',
  name: 'Test',
  media: { size: '30x50' },
  elements: [
    { id: 'a', type: 'rect', x: 10, y: 10, w: 50, h: 30 },
    { id: 'g', type: 'group', x: 0, y: 0, children: [{ id: 'b', type: 'text', text: 'Hi', x: 0, y: 0 }] },
  ],
});

describe('editor store', () => {
  it('transact makes one undo step; undo/redo restore doc and selection', () => {
    const s = createEditorStore(doc());
    s.setUi({ selection: ['a'] });
    s.transact('Move', (d) => {
      const el = findElement(d, 'a');
      if (el && el.type === 'rect') el.x = 20;
    }, { select: ['a', 'b'] });
    expect(s.getState().canUndo).toBe(true);
    expect(s.getState().undoLabel).toBe('Move');
    expect(s.getState().selection).toEqual(['a', 'b']);
    s.undo();
    expect((findElement(s.getState().doc, 'a') as { x: number }).x).toBe(10);
    expect(s.getState().selection).toEqual(['a']);
    s.redo();
    expect((findElement(s.getState().doc, 'a') as { x: number }).x).toBe(20);
    expect(s.getState().selection).toEqual(['a', 'b']);
  });

  it('a no-op recipe adds no history', () => {
    const s = createEditorStore(doc());
    expect(s.transact('Nothing', () => {})).toBe(false);
    expect(s.getState().canUndo).toBe(false);
  });

  it('coalesces a burst with the same key, splits after endBurst or timeout', () => {
    let t = 0;
    const s = createEditorStore(doc(), {}, () => t);
    const setX = (x: number) => s.transact('Move', (d) => {
      const el = findElement(d, 'a');
      if (el && el.type === 'rect') el.x = x;
    }, { coalesce: 'drag' });
    setX(11); t += 16; setX(12); t += 16; setX(13);
    s.endBurst();
    setX(14);
    t += COALESCE_MS + 1;
    setX(15);
    s.undo();
    expect((findElement(s.getState().doc, 'a') as { x: number }).x).toBe(14);
    s.undo();
    expect((findElement(s.getState().doc, 'a') as { x: number }).x).toBe(13);
    s.undo();
    expect((findElement(s.getState().doc, 'a') as { x: number }).x).toBe(10);
    expect(s.getState().canUndo).toBe(false);
  });

  it('new edits clear redo', () => {
    const s = createEditorStore(doc());
    s.transact('Rename', (d) => { d.name = 'X'; });
    s.undo();
    expect(s.getState().canRedo).toBe(true);
    s.transact('Rename', (d) => { d.name = 'Y'; });
    expect(s.getState().canRedo).toBe(false);
  });

  it('applyExternal is one step, prunes selection of deleted ids, never merges with a UI burst', () => {
    const s = createEditorStore(doc());
    s.setUi({ selection: ['a', 'b'] });
    s.transact('Move', (d) => { d.name = 'drag'; }, { coalesce: 'drag' });
    s.applyExternal('Agent edit', (d) => {
      d.elements.splice(0, 1);
      d.name = 'agent';
    });
    expect(s.getState().selection).toEqual(['b']);
    expect(s.getState().undoLabel).toBe('Agent edit');
    s.undo();
    expect(s.getState().doc.name).toBe('drag');
    expect(s.getState().selection).toEqual(['a', 'b']);
  });

  it('notifies subscribers and bumps docVersion', () => {
    const s = createEditorStore(doc());
    let n = 0;
    const off = s.subscribe(() => { n++; });
    s.transact('Rename', (d) => { d.name = 'Z'; });
    s.setUi({ tool: 'text' });
    off();
    s.setUi({ tool: 'rect' });
    expect(n).toBe(2);
    expect(s.getState().docVersion).toBe(1);
  });
});
