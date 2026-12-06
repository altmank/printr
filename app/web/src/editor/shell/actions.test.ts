import { describe, expect, it } from 'vitest';
import type { Template } from '@p1l/core';
import { createEditorStore } from '../model/store';
import { ACTIONS, action, allLocked, canGroup, canUngroup, escape, isEnabled, labelOf, selectedText } from './actions';
import { parseCombo } from './keymap';

const doc = (): Template => ({
  schema: 'p1l-template/1',
  id: 'my/test',
  name: 'Test',
  media: { size: '30x50' },
  elements: [
    { id: 'a', type: 'rect', x: 10, y: 10, w: 50, h: 30, locked: true },
    { id: 't', type: 'text', text: 'Hi', x: 0, y: 0 },
    { id: 'g', type: 'group', x: 0, y: 0, children: [{ id: 'b', type: 'text', text: 'In', x: 0, y: 0 }] },
  ],
});

const withSelection = (ids: string[]) => {
  const store = createEditorStore(doc());
  store.setUi({ selection: ids });
  return store;
};

describe('actions', () => {
  it('ids are unique and shortcuts parse', () => {
    expect(new Set(ACTIONS.map((a) => a.id)).size).toBe(ACTIONS.length);
    for (const a of ACTIONS) for (const k of a.shortcut ?? []) expect(parseCombo(k).key).not.toBe('');
  });

  it('no shortcut is bound twice', () => {
    const seen = new Map<string, string>();
    for (const a of ACTIONS)
      for (const k of a.shortcut ?? []) {
        expect(seen.get(k), `${k} on ${a.id}`).toBeUndefined();
        seen.set(k, a.id);
      }
  });

  it('group needs two siblings; ungroup needs a group', () => {
    expect(canGroup(withSelection(['a']).getState())).toBe(false);
    expect(canGroup(withSelection(['a', 't']).getState())).toBe(true);
    expect(canGroup(withSelection(['a', 'b']).getState())).toBe(false);
    expect(canUngroup(withSelection(['g']).getState())).toBe(true);
    expect(canUngroup(withSelection(['a']).getState())).toBe(false);
  });

  it('selection-bound actions are disabled with nothing selected', () => {
    const empty = withSelection([]).getState();
    for (const id of ['duplicate', 'delete', 'copy', 'cut', 'group']) expect(isEnabled(action(id), empty)).toBe(false);
    expect(isEnabled(action('selectAll'), empty)).toBe(true);
  });

  it('lock state and text selection', () => {
    expect(allLocked(withSelection(['a']).getState())).toBe(true);
    expect(allLocked(withSelection(['a', 't']).getState())).toBe(false);
    expect(selectedText(withSelection(['t']).getState())).toBe('t');
    expect(selectedText(withSelection(['a']).getState())).toBeNull();
  });

  it('undo label follows the history', () => {
    const store = createEditorStore(doc());
    expect(labelOf(action('undo'), store.getState())).toBe('Undo');
    store.transact('Move', (d) => {
      d.name = 'Moved';
    });
    expect(labelOf(action('undo'), store.getState())).toBe('Undo Move');
  });

  it('Esc leaves text editing, then clears selection, then returns to select', () => {
    const store = withSelection(['t']);
    store.setUi({ editingTextId: 't', tool: 'rect' });
    escape(store);
    expect(store.getState().editingTextId).toBeNull();
    expect(store.getState().selection).toEqual(['t']);
    escape(store);
    expect(store.getState().selection).toEqual([]);
    expect(store.getState().tool).toBe('rect');
    escape(store);
    expect(store.getState().tool).toBe('select');
  });
});
