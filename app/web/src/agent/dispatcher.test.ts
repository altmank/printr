import { describe, expect, it } from 'vitest';
import type { Template } from '@p1l/core';
import { createDispatcher } from './dispatcher';
import type { AgentHost, DocumentDraft, PrintJob } from './host';
import { AGENT_COLLECTION, AgentError, ErrorCode, type LabelSummary, type OpenDocument, type Screen } from './protocol';

const template = (name = 'Pipe tag'): Template => ({
  schema: 'p1l-template/1',
  id: 'test/pipe',
  name,
  media: { size: '30x50' },
  fields: [{ id: 'tag', type: 'text', label: 'Tag' }],
  elements: [{ id: 'title', type: 'text', text: '{tag}', x: 0, y: 0, w: 384, h: 60, size: 40 }],
});

const summary = (id: string, name: string): LabelSummary => ({ id, source: 'saved', name, media: '30x50', fields: ['tag'] });

function fakeHost(opts: { open?: boolean; capture?: boolean } = {}) {
  const labels = new Map([['l1', { label: summary('l1', 'Saved tag'), template: template('Saved tag') }]]);
  let doc: OpenDocument | null = opts.open === false
    ? null
    : { labelId: 'l1', template: template(), selection: [], dirty: false, values: {}, revision: 3 };
  const calls = {
    list: [] as unknown[],
    saved: [] as { template: Template; options: { id?: string; collection: string } }[],
    opened: [] as [string, string][],
    navigated: [] as [Screen, string | undefined][],
    printed: [] as PrintJob[],
    edits: [] as string[],
    presets: [] as [string, string, Record<string, unknown>][],
  };
  const host: AgentHost = {
    app: { kind: 'desktop', name: 'PrintR test', version: '0.0.0', instanceId: 'i-1' },
    status: async () => ({
      screen: 'home', routeId: null, openDocument: null, library: { saved: 1, bundled: 0, agent: 0 },
      printer: { connected: false }, agentPrinting: 'ask',
    }),
    listLabels: async (filter) => {
      calls.list.push(filter);
      return [...labels.values()].map((l) => l.label);
    },
    getLabel: async (id) => labels.get(id) ?? null,
    saveLabel: async (t, options) => {
      calls.saved.push({ template: t, options });
      return { id: options.id ?? 'new-1', created: options.id === undefined };
    },
    openLabel: async (id, screen) => {
      calls.opened.push([id, screen]);
    },
    navigate: async (screen, id) => {
      calls.navigated.push([screen, id]);
    },
    getOpenDocument: () => doc,
    editOpenDocument: (label, recipe) => {
      if (!doc) throw new AgentError(ErrorCode.NoOpenDocument, 'closed');
      const draft: DocumentDraft = structuredClone({ template: doc.template, selection: [...doc.selection], values: { ...doc.values } });
      recipe(draft);
      calls.edits.push(label);
      doc = { ...doc, ...draft, dirty: true, revision: doc.revision + 1 };
      return doc;
    },
    confirmAndPrint: async (job) => {
      calls.printed.push(job);
      return { printed: job.copies };
    },
    subscribe: () => () => {},
    savePreset: async (labelId, name, values) => {
      calls.presets.push([labelId, name, { ...values }]);
      return { id: 'p/1', created: true };
    },
    ...(opts.capture ? { captureScreen: async () => ({ png: 'iVBOR', width: 2, height: 1 }) } : {}),
  };
  return { host, calls, dispatch: createDispatcher(host), doc: () => doc };
}

async function rejects(p: Promise<unknown>, code: number, contains: string): Promise<AgentError> {
  const err = await p.then(() => null, (e: unknown) => e);
  expect(err).toBeInstanceOf(AgentError);
  const e = err as AgentError;
  expect(e.code).toBe(code);
  expect(e.message).toContain(contains);
  return e;
}

describe('routing', () => {
  it('rejects unknown methods, listing the known ones', async () => {
    const { dispatch } = fakeHost();
    await rejects(dispatch('toString', {}), ErrorCode.MethodNotFound, 'methods: status, listLabels');
  });

  it('rejects non-object params', async () => {
    const { dispatch } = fakeHost();
    await rejects(dispatch('status', [1]), ErrorCode.InvalidParams, 'params must be an object');
  });
});

describe('status', () => {
  it('adds the app identity', async () => {
    const { dispatch, host } = fakeHost();
    const r = (await dispatch('status', {})) as { app: unknown; screen: string };
    expect(r.app).toEqual(host.app);
    expect(r.screen).toBe('home');
  });
});

describe('listLabels', () => {
  it('defaults source to all and passes filters through', async () => {
    const { dispatch, calls } = fakeHost();
    const r = (await dispatch('listLabels', { query: 'pipe' })) as { labels: LabelSummary[] };
    expect(r.labels.map((l) => l.id)).toEqual(['l1']);
    expect(calls.list).toEqual([{ source: 'all', query: 'pipe', collection: undefined }]);
  });

  it('rejects a bad source', async () => {
    const { dispatch } = fakeHost();
    await rejects(dispatch('listLabels', { source: 'mine' }), ErrorCode.InvalidParams, '"source" must be one of saved, bundled, all');
  });
});

describe('getLabel', () => {
  it('returns the label and template', async () => {
    const { dispatch } = fakeHost();
    const r = (await dispatch('getLabel', { id: 'l1' })) as { label: LabelSummary; template: Template };
    expect(r.label.name).toBe('Saved tag');
    expect(r.template.name).toBe('Saved tag');
  });

  it('fails with NotFound for an unknown id, and InvalidParams without one', async () => {
    const { dispatch } = fakeHost();
    await rejects(dispatch('getLabel', { id: 'nope' }), ErrorCode.NotFound, 'no label "nope"');
    await rejects(dispatch('getLabel', {}), ErrorCode.InvalidParams, '"id" is required');
    await rejects(dispatch('getLabel', { id: 7 }), ErrorCode.InvalidParams, '"id" must be a non-empty string');
  });
});

describe('saveLabel', () => {
  it('saves the original template into the agent collection by default', async () => {
    const { dispatch, calls } = fakeHost();
    const t = template();
    expect(await dispatch('saveLabel', { template: t })).toEqual({ id: 'new-1', created: true });
    expect(calls.saved[0]!.template).toBe(t);
    expect(calls.saved[0]!.options).toEqual({ id: undefined, collection: AGENT_COLLECTION });
  });

  it('passes id and collection through', async () => {
    const { dispatch, calls } = fakeHost();
    await dispatch('saveLabel', { template: template(), id: 'l1', collection: 'pipes' });
    expect(calls.saved[0]!.options).toEqual({ id: 'l1', collection: 'pipes' });
  });

  it('refuses an invalid template without saving', async () => {
    const { dispatch, calls } = fakeHost();
    const e = await rejects(dispatch('saveLabel', { template: { name: 'x' } }), ErrorCode.InvalidTemplate, 'problem(s)');
    expect(Array.isArray(e.data)).toBe(true);
    await rejects(dispatch('saveLabel', {}), ErrorCode.InvalidParams, '"template" is required');
    expect(calls.saved).toEqual([]);
  });
});

describe('savePreset', () => {
  it('saves values for a known label under a trimmed name', async () => {
    const { dispatch, calls } = fakeHost();
    expect(await dispatch('savePreset', { labelId: 'l1', name: '  Main   valve ', values: { tag: 'V-1' } })).toEqual({ id: 'p/1', created: true });
    expect(calls.presets).toEqual([['l1', 'Main valve', { tag: 'V-1' }]]);
  });

  it('refuses unknown labels, unknown field ids and empty values', async () => {
    const { dispatch, calls } = fakeHost();
    await rejects(dispatch('savePreset', { labelId: 'nope', name: 'x', values: { tag: 'a' } }), ErrorCode.NotFound, 'no label "nope"');
    await rejects(dispatch('savePreset', { labelId: 'l1', name: 'x', values: { bogus: 'a' } }), ErrorCode.InvalidParams, 'unknown field id(s) bogus');
    await rejects(dispatch('savePreset', { labelId: 'l1', name: 'x', values: {} }), ErrorCode.InvalidParams, 'at least one field');
    await rejects(dispatch('savePreset', { labelId: 'l1', name: '   ', values: { tag: 'a' } }), ErrorCode.InvalidParams, 'more than spaces');
    await rejects(dispatch('savePreset', { name: 'x', values: { tag: 'a' } }), ErrorCode.InvalidParams, '"labelId" is required');
    expect(calls.presets).toEqual([]);
  });
});

describe('openLabel', () => {
  it('opens in the designer by default', async () => {
    const { dispatch, calls } = fakeHost();
    expect(await dispatch('openLabel', { id: 'l1' })).toEqual({ screen: 'edit' });
    expect(await dispatch('openLabel', { id: 'l1', screen: 'print' })).toEqual({ screen: 'print' });
    expect(calls.opened).toEqual([['l1', 'edit'], ['l1', 'print']]);
  });

  it('rejects other screens', async () => {
    const { dispatch } = fakeHost();
    await rejects(dispatch('openLabel', { id: 'l1', screen: 'home' }), ErrorCode.InvalidParams, '"screen" must be one of edit, print');
  });
});

describe('getOpenDocument', () => {
  it('returns the document or null', async () => {
    expect(((await fakeHost().dispatch('getOpenDocument', {})) as { document: OpenDocument }).document.revision).toBe(3);
    expect(await fakeHost({ open: false }).dispatch('getOpenDocument', {})).toEqual({ document: null });
  });
});

describe('applyEdits', () => {
  const rename = { op: 'update', id: 'title', set: { text: 'PIPE' } };

  it('applies ops as one labelled step and returns the document', async () => {
    const { dispatch, calls } = fakeHost();
    const r = (await dispatch('applyEdits', { ops: [rename], baseRevision: 3 })) as { document: OpenDocument };
    expect(r.document.revision).toBe(4);
    expect(r.document.template.elements[0]).toMatchObject({ text: 'PIPE' });
    expect(calls.edits).toEqual(['Agent edit']);
  });

  it('uses the given undo label', async () => {
    const { dispatch, calls } = fakeHost();
    await dispatch('applyEdits', { ops: [rename], label: 'Rename' });
    expect(calls.edits).toEqual(['Rename']);
  });

  it('needs an open document', async () => {
    const { dispatch } = fakeHost({ open: false });
    await rejects(dispatch('applyEdits', { ops: [rename] }), ErrorCode.NoOpenDocument, 'open_in_app');
  });

  it('refuses a stale revision', async () => {
    const { dispatch, doc } = fakeHost();
    await rejects(
      dispatch('applyEdits', { ops: [rename], baseRevision: 2 }),
      ErrorCode.InvalidParams,
      'the document changed (revision 3, you had 2); call get_open_document and retry',
    );
    expect(doc()!.revision).toBe(3);
  });

  it('rejects bad params', async () => {
    const { dispatch } = fakeHost();
    await rejects(dispatch('applyEdits', { ops: [] }), ErrorCode.InvalidParams, '"ops" must be a non-empty array');
    await rejects(dispatch('applyEdits', { ops: [rename], baseRevision: 'x' }), ErrorCode.InvalidParams, '"baseRevision"');
  });

  it('leaves the document unchanged when an op or the result is invalid', async () => {
    const { dispatch, doc } = fakeHost();
    await rejects(dispatch('applyEdits', { ops: [rename, { op: 'remove', id: 'ghost' }] }), ErrorCode.NotFound, 'ops[1] (remove)');
    await rejects(dispatch('applyEdits', { ops: [{ op: 'update', id: 'title', set: { w: 'wide' } }] }), ErrorCode.InvalidTemplate, 'problem(s)');
    expect(doc()!.revision).toBe(3);
    expect(doc()!.template.elements[0]).toMatchObject({ text: '{tag}' });
  });
});

describe('navigate', () => {
  it('navigates, requiring an id for edit and print', async () => {
    const { dispatch, calls } = fakeHost();
    expect(await dispatch('navigate', { screen: 'settings' })).toEqual({ screen: 'settings' });
    expect(await dispatch('navigate', { screen: 'print', id: 'l1' })).toEqual({ screen: 'print' });
    expect(calls.navigated).toEqual([['settings', undefined], ['print', 'l1']]);
    await rejects(dispatch('navigate', { screen: 'edit' }), ErrorCode.InvalidParams, '"id" is required for the "edit" screen');
    await rejects(dispatch('navigate', {}), ErrorCode.InvalidParams, '"screen" is required');
    await rejects(dispatch('navigate', { screen: 'moon' }), ErrorCode.InvalidParams, '"screen" must be one of');
  });
});

describe('captureScreen', () => {
  it('captures when the host can', async () => {
    expect(await fakeHost({ capture: true }).dispatch('captureScreen', {})).toEqual({ png: 'iVBOR', width: 2, height: 1 });
  });

  it('is Unsupported otherwise', async () => {
    await rejects(fakeHost().dispatch('captureScreen', {}), ErrorCode.Unsupported, "can't capture");
  });
});

describe('print', () => {
  it('prints a label by id, titled with the label name', async () => {
    const { dispatch, calls } = fakeHost();
    expect(await dispatch('print', { id: 'l1', values: { tag: 'L-7' }, copies: 2 })).toEqual({ printed: 2 });
    expect(calls.printed[0]).toMatchObject({ values: { tag: 'L-7' }, copies: 2, title: 'Saved tag' });
    expect(calls.printed[0]!.template.name).toBe('Saved tag');
  });

  it('prints a template, one copy by default', async () => {
    const { dispatch, calls } = fakeHost();
    const t = template('Ad hoc');
    await dispatch('print', { template: t });
    expect(calls.printed[0]).toEqual({ template: t, values: {}, copies: 1, title: 'Ad hoc' });
  });

  it('needs exactly one of id and template', async () => {
    const { dispatch } = fakeHost();
    await rejects(dispatch('print', {}), ErrorCode.InvalidParams, 'exactly one of "id"');
    await rejects(dispatch('print', { id: 'l1', template: template() }), ErrorCode.InvalidParams, 'exactly one of "id"');
  });

  it('checks copies, values, the label and the template', async () => {
    const { dispatch, calls } = fakeHost();
    for (const copies of [0, 21, 1.5, '2']) {
      await rejects(dispatch('print', { id: 'l1', copies }), ErrorCode.InvalidParams, '"copies" must be a whole number from 1 to 20');
    }
    await rejects(dispatch('print', { id: 'l1', values: { tag: { x: 1 } } }), ErrorCode.InvalidParams, '"values" must be an object');
    await rejects(dispatch('print', { id: 'nope' }), ErrorCode.NotFound, 'no label "nope"');
    await rejects(dispatch('print', { template: { name: 'x' } }), ErrorCode.InvalidTemplate, 'problem(s)');
    expect(calls.printed).toEqual([]);
  });
});
