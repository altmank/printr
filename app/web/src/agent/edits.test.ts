import { produce } from 'immer';
import { describe, expect, it } from 'vitest';
import type { Element, GroupElement, Template } from '@p1l/core';
import { applyAndValidate, applyEditOps, validateDocument } from './edits';
import type { DocumentDraft } from './host';
import { AgentError, EDIT_OPS, ErrorCode, type EditOp } from './protocol';

const template = (): Template => ({
  schema: 'p1l-template/1',
  id: 'test/label',
  name: 'Test',
  description: 'fixture',
  media: { size: '30x50' },
  fields: [{ id: 'tag', type: 'text', label: 'Tag' }],
  elements: [
    { id: 'title', type: 'text', text: '{tag}', x: 0, y: 0, w: 384, h: 60, size: 40 },
    {
      id: 'box', type: 'group', x: 0, y: 80, w: 384, h: 160, children: [
        { id: 'frame', type: 'rect', w: 384, h: 160 },
        { id: 'inner', type: 'group', children: [{ id: 'label', type: 'text', text: 'x' }] },
      ],
    },
  ],
});

const doc = (selection: string[] = []): DocumentDraft => ({ template: template(), selection, values: { tag: 'L-001' } });

const ids = (els: readonly Element[]): string[] => els.map((e) => e.id);
const group = (d: DocumentDraft, id: string): GroupElement => {
  const walk = (els: readonly Element[]): GroupElement | undefined => {
    for (const e of els) {
      if (e.type !== 'group') continue;
      if (e.id === id) return e;
      const g = walk(e.children);
      if (g) return g;
    }
    return undefined;
  };
  return walk(d.template.elements)!;
};

function fails(d: DocumentDraft, ops: unknown, code: number, prefix: string, contains?: string): AgentError {
  let err: unknown;
  try {
    applyEditOps(d, ops as EditOp[]);
  } catch (e) {
    err = e;
  }
  expect(err).toBeInstanceOf(AgentError);
  const e = err as AgentError;
  expect(e.code).toBe(code);
  expect(e.message.slice(0, prefix.length)).toBe(prefix);
  if (contains) expect(e.message).toContain(contains);
  return e;
}

describe('replace', () => {
  it('copies the template and prunes the selection', () => {
    const d = doc(['title', 'frame']);
    const next = { ...template(), elements: [{ id: 'title', type: 'text', text: 'new', w: 10, h: 10 } as Element] };
    applyEditOps(d, [{ op: 'replace', template: next }]);
    next.elements.push({ id: 'late', type: 'rect', w: 1, h: 1 });
    expect(ids(d.template.elements)).toEqual(['title']);
    expect(d.selection).toEqual(['title']);
  });
});

describe('add', () => {
  it('appends on top by default and clamps the index', () => {
    const d = doc();
    applyEditOps(d, [
      { op: 'add', element: { id: 'a', type: 'rect', w: 1, h: 1 } },
      { op: 'add', element: { id: 'b', type: 'rect', w: 1, h: 1 }, index: -5 },
      { op: 'add', element: { id: 'c', type: 'rect', w: 1, h: 1 }, index: 99 },
    ]);
    expect(ids(d.template.elements)).toEqual(['b', 'title', 'box', 'a', 'c']);
  });

  it('inserts into a nested group', () => {
    const d = doc();
    applyEditOps(d, [{ op: 'add', element: { id: 'n', type: 'text', text: 'n' }, parent: 'inner', index: 0 }]);
    expect(ids(group(d, 'inner').children)).toEqual(['n', 'label']);
  });

  it('generates unique ids from the type without touching the input', () => {
    const d = doc();
    const el = { type: 'text', text: 'a' } as Element;
    applyEditOps(d, [
      { op: 'add', element: el },
      { op: 'add', element: { id: '', type: 'text', text: 'b' } },
      { op: 'add', element: { type: 'rect', w: 1, h: 1 } as Element, parent: 'box' },
    ]);
    expect(ids(d.template.elements).slice(2)).toEqual(['text-1', 'text-2']);
    expect(group(d, 'box').children.at(-1)?.id).toBe('rect-1');
    expect(el.id).toBeUndefined();
  });

  it('rejects duplicate ids, missing or non-group parents and unknown types', () => {
    fails(doc(), [{ op: 'add', element: { id: 'label', type: 'rect', w: 1, h: 1 } }], ErrorCode.InvalidParams, 'ops[0] (add): id "label" is already used');
    fails(doc(), [{ op: 'add', element: { id: 'x', type: 'rect' }, parent: 'nope' }], ErrorCode.NotFound, 'ops[0] (add): no group "nope"; ids: title, box');
    fails(doc(), [{ op: 'add', element: { id: 'x', type: 'rect' }, parent: 'frame' }], ErrorCode.InvalidParams, 'ops[0] (add): "frame" is a rect, not a group');
    fails(doc(), [{ op: 'add', element: { type: 'blob' } }], ErrorCode.InvalidParams, 'ops[0] (add): element "type" must be one of text, rect');
  });
});

describe('update', () => {
  it('shallow-merges and deletes null keys, anywhere in the tree', () => {
    const d = doc();
    applyEditOps(d, [
      { op: 'update', id: 'title', set: { text: 'PIPE', size: null } },
      { op: 'update', id: 'label', set: { text: 'deep', weight: 'bold' } },
    ]);
    expect(d.template.elements[0]).toEqual({ id: 'title', type: 'text', text: 'PIPE', x: 0, y: 0, w: 384, h: 60 });
    expect(group(d, 'inner').children[0]).toMatchObject({ text: 'deep', weight: 'bold' });
  });

  it('rejects unknown ids, id/type changes and children', () => {
    fails(doc(), [{ op: 'update', id: 'title-x', set: {} }], ErrorCode.NotFound, 'ops[0] (update): no element "title-x"; ids: title, box, frame, inner, label');
    fails(doc(), [{ op: 'update', id: 'title', set: { id: 'other' } }], ErrorCode.InvalidParams, 'ops[0] (update): "id" can\'t change');
    fails(doc(), [{ op: 'update', id: 'title', set: { type: 'rect' } }], ErrorCode.InvalidParams, 'ops[0] (update): "type" can\'t change');
    fails(doc(), [{ op: 'update', id: 'box', set: { children: [] } }], ErrorCode.InvalidParams, 'ops[0] (update): "children" can\'t be set');
    const d = doc();
    applyEditOps(d, [{ op: 'update', id: 'title', set: { id: 'title', type: 'text', x: 5 } }]);
    expect(d.template.elements[0]).toMatchObject({ id: 'title', x: 5 });
  });
});

describe('remove', () => {
  it('removes a nested group and its descendants from the selection', () => {
    const d = doc(['title', 'inner', 'label']);
    applyEditOps(d, [{ op: 'remove', id: 'inner' }]);
    expect(ids(group(d, 'box').children)).toEqual(['frame']);
    expect(d.selection).toEqual(['title']);
    fails(d, [{ op: 'remove', id: 'inner' }], ErrorCode.NotFound, 'ops[0] (remove): no element "inner"');
  });
});

describe('move', () => {
  it('reorders in place, moves to the top level and into groups', () => {
    const d = doc();
    applyEditOps(d, [{ op: 'move', id: 'frame', index: 99 }]);
    expect(ids(group(d, 'box').children)).toEqual(['inner', 'frame']);
    applyEditOps(d, [{ op: 'move', id: 'label', index: 0, parent: null }]);
    expect(ids(d.template.elements)).toEqual(['label', 'title', 'box']);
    expect(group(d, 'inner').children).toEqual([]);
    applyEditOps(d, [{ op: 'move', id: 'title', index: -1, parent: 'inner' }]);
    expect(ids(group(d, 'inner').children)).toEqual(['title']);
  });

  it('rejects moving a group into itself or a descendant', () => {
    fails(doc(), [{ op: 'move', id: 'box', index: 0, parent: 'box' }], ErrorCode.InvalidParams, 'ops[0] (move): can\'t move "box" into itself');
    fails(doc(), [{ op: 'move', id: 'box', index: 0, parent: 'inner' }], ErrorCode.InvalidParams, 'ops[0] (move): can\'t move "box" into its own descendant "inner"');
    fails(doc(), [{ op: 'move', id: 'title', index: 0, parent: 'frame' }], ErrorCode.InvalidParams, 'ops[0] (move): "frame" is a rect');
  });

  it('works on an immer draft', () => {
    const before = doc();
    const after = produce(before, (d) => applyEditOps(d, [{ op: 'move', id: 'label', index: 0, parent: null }]));
    expect(ids(after.template.elements)).toEqual(['label', 'title', 'box']);
    expect(ids(group(before, 'inner').children)).toEqual(['label']);
  });
});

describe('setProps', () => {
  it('sets and deletes allowed props', () => {
    const d = doc();
    applyEditOps(d, [{ op: 'setProps', set: { name: 'Renamed', description: null, tags: ['a'] } }]);
    expect(d.template).toMatchObject({ name: 'Renamed', tags: ['a'] });
    expect('description' in d.template).toBe(false);
  });

  it('rejects other keys and removing required props', () => {
    fails(doc(), [{ op: 'setProps', set: { elements: [] } }], ErrorCode.InvalidParams, 'ops[0] (setProps): "elements" can\'t be set', 'allowed: name, description');
    fails(doc(), [{ op: 'setProps', set: { media: null } }], ErrorCode.InvalidParams, 'ops[0] (setProps): "media" is required');
  });
});

describe('fields and values', () => {
  it('upserts fields, creating the list when absent', () => {
    const d = doc();
    applyEditOps(d, [
      { op: 'upsertField', field: { id: 'tag', type: 'text', label: 'Tag no.' } },
      { op: 'upsertField', field: { id: 'size', type: 'number', label: 'Size' } },
    ]);
    expect(d.template.fields?.map((f) => [f.id, f.label])).toEqual([['tag', 'Tag no.'], ['size', 'Size']]);
    delete d.template.fields;
    applyEditOps(d, [{ op: 'upsertField', field: { id: 'x', type: 'boolean', label: 'X' } }]);
    expect(d.template.fields).toHaveLength(1);
  });

  it('removes a field with its value and drops an empty list', () => {
    const d = doc();
    applyEditOps(d, [{ op: 'removeField', id: 'tag' }]);
    expect('fields' in d.template).toBe(false);
    expect(d.values).toEqual({});
    fails(d, [{ op: 'removeField', id: 'tag' }], ErrorCode.NotFound, 'ops[0] (removeField): no field "tag"; fields: (none)');
  });

  it('sets and clears preview values for existing fields only', () => {
    const d = doc();
    applyEditOps(d, [{ op: 'setValue', field: 'tag', value: 'L-002' }]);
    expect(d.values.tag).toBe('L-002');
    applyEditOps(d, [{ op: 'setValue', field: 'tag', value: null }]);
    expect(d.values).toEqual({});
    fails(d, [{ op: 'setValue', field: 'nope', value: 1 }], ErrorCode.NotFound, 'ops[0] (setValue): no field "nope"; fields: tag');
  });
});

describe('select', () => {
  it('sets the selection or names the missing ids', () => {
    const d = doc();
    applyEditOps(d, [{ op: 'select', ids: ['label', 'title'] }]);
    expect(d.selection).toEqual(['label', 'title']);
    fails(d, [{ op: 'select', ids: ['title', 'x', 'y'] }], ErrorCode.NotFound, 'ops[0] (select): no element "x", "y"; ids: title');
  });
});

describe('op shape', () => {
  it('rejects unknown ops, bad members and non-arrays, naming the failing op', () => {
    fails(doc(), [{ op: 'rename' }], ErrorCode.InvalidParams, 'ops[0] (rename): unknown op "rename"', `ops: ${EDIT_OPS.join(', ')}`);
    fails(doc(), [42], ErrorCode.InvalidParams, 'ops[0] (?): each op must be an object');
    fails(doc(), [{ op: 'select', ids: [] }, { op: 'update', id: 'title' }], ErrorCode.InvalidParams, 'ops[1] (update): "set" must be');
    fails(doc(), [{ op: 'move', id: 'title' }], ErrorCode.InvalidParams, 'ops[0] (move): "index" must be a number');
    fails(doc(), [{ op: 'setValue', field: 'tag', value: {} }], ErrorCode.InvalidParams, 'ops[0] (setValue): "value" must be');
    fails(doc(), { op: 'remove' }, ErrorCode.InvalidParams, '"ops" must be an array');
  });
});

describe('validation', () => {
  it('returns a valid template and throws InvalidTemplate with the issues otherwise', () => {
    expect(validateDocument(template()).name).toBe('Test');
    const bad = { ...template(), name: '', elements: [{ id: 'r', type: 'rect' }, { id: 'r', type: 'rect', w: 1, h: 1 }] };
    let err: unknown;
    try {
      validateDocument(bad);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(AgentError);
    expect((err as AgentError).code).toBe(ErrorCode.InvalidTemplate);
    expect((err as AgentError).message).toMatch(/^\d+ problem\(s\): name: /);
    expect(Array.isArray((err as AgentError).data)).toBe(true);
  });

  it('applyAndValidate aborts an immer change that breaks the template', () => {
    const before = doc();
    const run = (ops: EditOp[]) => produce(before, (d) => applyAndValidate(d, ops));
    expect(run([{ op: 'update', id: 'title', set: { text: 'ok' } }]).template.elements[0]).toMatchObject({ text: 'ok' });
    expect(() => run([{ op: 'update', id: 'title', set: { w: null } }])).toThrow(/problem\(s\): elements\[0\]: text "title" needs w and h/);
    expect(before.template.elements[0]).toMatchObject({ text: '{tag}', w: 384 });
  });
});
