import { describe, expect, it } from 'vitest';
import type { Template } from '@p1l/core';
import { addField, renameField } from './commands';
import { renameRefs, suggestField, unknownRefs } from './fieldRefs';
import { createEditorStore } from './store';
import { fixtureDoc } from './testing';
import { findElement } from './tree';

describe('field refs', () => {
  const ids = new Set(['location', 'tag']);

  it('finds unknown refs, ignoring fields, built-ins and literal braces', () => {
    expect(unknownRefs('{item} at {location} on {today|date:DD} {{literal}} {item}', ids)).toEqual(['item']);
    expect(unknownRefs('no refs', ids)).toEqual([]);
  });

  it('suggests the likely field', () => {
    expect(suggestField('Location', ids)).toBe('location');
    expect(suggestField('locaton', ids)).toBe('location');
    expect(suggestField('item', ids)).toBeUndefined();
  });

  it('renames refs with formatters and nested refs, not literals or longer names', () => {
    expect(renameRefs('{field1} {field1|upper} {x|add:{field1}m} {{field1}} {field10}', 'field1', 'item'))
      .toBe('{item} {item|upper} {x|add:{item}m} {{field1}} {field10}');
  });
});

describe('renameField', () => {
  it('changes the id and every placeholder in one undo step', () => {
    const doc: Template = {
      ...fixtureDoc(),
      fields: [{ id: 'field1', type: 'text', label: 'Field 1' }],
      elements: [
        { id: 't', type: 'text', text: 'Item: {field1}', x: 0, y: 0, w: 100, h: 30 },
        { id: 'g', type: 'group', x: 0, y: 40, w: 100, h: 40, children: [{ id: 'q', type: 'qr', data: 'x/{field1}', x: 0, y: 0, w: 40, h: 40 }] },
      ],
    };
    const st = createEditorStore(doc);
    renameField(st, 'field1', 'item', { label: 'Item' });
    const d = st.getState().doc;
    expect(d.fields?.[0]).toMatchObject({ id: 'item', label: 'Item' });
    expect(findElement(d, 't')).toMatchObject({ text: 'Item: {item}' });
    expect(findElement(d, 'q')).toMatchObject({ data: 'x/{item}' });
    st.undo();
    expect(findElement(st.getState().doc, 't')).toMatchObject({ text: 'Item: {field1}' });
  });

  it('adds a field with a chosen id', () => {
    const st = createEditorStore({ ...fixtureDoc(), fields: [], elements: [] });
    expect(addField(st, 'text', { id: 'item', label: 'Item' })).toBe('item');
    expect(st.getState().doc.fields?.[0]).toMatchObject({ id: 'item', label: 'Item', type: 'text' });
  });
});
