import type { Bitmap1, FieldValue, Template } from '@p1l/core';
import { describe, expect, it, vi } from 'vitest';
import { AgentError, ErrorCode, type Screen } from '@/agent/protocol';
import { createEditorStore } from '@/editor/model/store';
import type { CatalogEntry } from '@/library/catalog-core';
import type { SavedLabel } from '@/library/store/types';
import { createAgentHost, type AgentHostDeps } from './agent-host';
import type { OpenDesignerHandle } from './open-designer';

const tpl = (id: string, name: string, extra: Partial<Template> = {}): Template => ({
  schema: 'p1l-template/1',
  id,
  name,
  media: { size: '30x50' },
  fields: [{ id: 'code', type: 'text', label: 'Code' }] as Template['fields'],
  elements: [{ type: 'text', id: 't1', x: 0, y: 0, w: 100, h: 40, text: '{code}' }] as Template['elements'],
  ...extra,
});

function setup(opts: { connected?: boolean; confirm?: { ok: boolean; allowSession: boolean } } = {}) {
  const saved = new Map<string, SavedLabel & { collection?: string }>();
  saved.set('my/a', { id: 'my/a', template: tpl('my/a', 'Pantry jar', { tags: ['kitchen'] }), createdAt: 1, updatedAt: 2, favorite: false });
  const bundled: CatalogEntry[] = [
    { id: 'pipes/flow', name: 'Pipe flow', category: 'pipes', tags: ['plumbing'], media: { size: '30x50' }, sizeKey: '30x50', featured: false, order: 0, template: tpl('pipes/flow', 'Pipe flow') },
  ];
  let route: { screen: Screen; id: string | null } = { screen: 'home', id: null };
  let designer: OpenDesignerHandle | null = null;
  let values: Record<string, FieldValue> = {};
  const printed: number[] = [];
  const confirmPrint = vi.fn(async () => opts.confirm ?? { ok: true, allowSession: false });
  const notifyOverwrite = vi.fn();
  let n = 0;
  const presets: { id: string; templateId: string; name: string; values: Record<string, FieldValue> }[] = [];
  const deps: AgentHostDeps = {
    app: { kind: 'desktop', name: 'P1L Labels', version: '0.0.0', instanceId: 'test' },
    labels: {
      snapshot: () => [...saved.values()],
      getLabel: async (id) => saved.get(id),
      putLabel: async (d) => void saved.set(d.id, d),
      newId: () => `my/new${++n}`,
      subscribe: () => () => {},
    },
    bundled: () => bundled,
    designer: { get: () => designer, onChange: () => () => {} },
    router: { current: () => route, go: (screen, id) => void (route = { screen, id: id ?? null }), onChange: () => () => {} },
    printer: {
      info: () => ({ connected: opts.connected ?? true, name: 'P1L-3A1F' }),
      print: async (b) => {
        printed.push(b.length);
        return 'done';
      },
      onChange: () => () => {},
    },
    render: async (_t, _v, copies) => Array.from({ length: copies }, () => ({}) as Bitmap1),
    confirmPrint,
    notifyOverwrite,
    presets: {
      forTemplate: (id) => presets.filter((p) => p.templateId === id),
      save: async (templateId, name, v) => {
        const same = presets.find((p) => p.templateId === templateId && p.name.toLowerCase() === name.toLowerCase());
        if (same) return same;
        const p = { id: `p/${presets.length + 1}`, templateId, name, values: { ...v } };
        presets.push(p);
        return p;
      },
    },
    now: () => 1000,
  };
  const openDesigner = (doc: Template, labelId: string | null = doc.id) => {
    const store = createEditorStore(doc);
    designer = { labelId, store, getValues: () => values, setValues: (v) => void (values = { ...v }), isDirty: () => false };
    return store;
  };
  return { host: createAgentHost(deps), presets, saved, route: () => route, openDesigner, printed, confirmPrint, notifyOverwrite, values: () => values };
}

describe('AgentHost', () => {
  it('saves presets into the preset store and reports updates by name', async () => {
    const { host, presets } = setup();
    expect(await host.savePreset!('my/a', 'Rice', { code: 'R1' })).toEqual({ id: 'p/1', created: true });
    expect(await host.savePreset!('my/a', 'RICE', { code: 'R2' })).toEqual({ id: 'p/1', created: false });
    expect(presets).toEqual([{ id: 'p/1', templateId: 'my/a', name: 'Rice', values: { code: 'R1' } }]);
  });

  it('lists saved and bundled labels with query and collection filters', async () => {
    const { host } = setup();
    expect((await host.listLabels({ source: 'all' })).map((l) => l.id)).toEqual(['my/a', 'pipes/flow']);
    expect((await host.listLabels({ source: 'all', query: 'KITCHEN' })).map((l) => l.id)).toEqual(['my/a']);
    expect(await host.listLabels({ source: 'bundled', query: 'plumb' })).toHaveLength(1);
    expect(await host.listLabels({ source: 'all', collection: 'agent' })).toEqual([]);
    const [a] = await host.listLabels({ source: 'saved' });
    expect(a).toMatchObject({ source: 'saved', media: '30x50', fields: ['code'] });
  });

  it('saves new labels into the agent collection and overwrites recoverably', async () => {
    const { host, saved, notifyOverwrite } = setup();
    const r = await host.saveLabel(tpl('x', 'Agent tag'), { collection: 'agent' });
    expect(r).toEqual({ id: 'my/new1', created: true });
    expect(saved.get('my/new1')).toMatchObject({ collection: 'agent', template: { id: 'my/new1', name: 'Agent tag' } });
    expect((await host.status()).library).toEqual({ saved: 2, bundled: 1, agent: 1 });

    await expect(host.saveLabel(tpl('y', 'Ghost'), { id: 'my/nope', collection: 'agent' })).rejects.toMatchObject({ code: ErrorCode.NotFound });
    const o = await host.saveLabel(tpl('whatever', 'Renamed jar'), { id: 'my/a', collection: 'agent' });
    expect(o).toEqual({ id: 'my/a', created: false });
    expect(saved.get('my/a')?.template).toMatchObject({ id: 'my/a', name: 'Renamed jar' });
    const restore = notifyOverwrite.mock.calls[0]?.[1] as () => void;
    restore();
    await Promise.resolve();
    expect(saved.get('my/a')?.template.name).toBe('Pantry jar');
  });

  it('opens and navigates, rejecting unknown ids', async () => {
    const { host, route } = setup();
    await host.openLabel('pipes/flow', 'print');
    expect(route()).toEqual({ screen: 'print', id: 'pipes/flow' });
    await expect(host.openLabel('nope', 'edit')).rejects.toMatchObject({ code: ErrorCode.NotFound });
    await expect(host.navigate('edit')).rejects.toBeInstanceOf(AgentError);
    await host.navigate('settings');
    expect(route().screen).toBe('settings');
  });

  it('edits the open document as one undo step, with selection and values', () => {
    const { host, openDesigner, values } = setup();
    expect(() => host.editOpenDocument('x', () => {})).toThrow(expect.objectContaining({ code: ErrorCode.NoOpenDocument }));
    const store = openDesigner(tpl('my/a', 'Pantry jar'));
    const doc = host.editOpenDocument('Agent: rename', (d) => {
      d.template.name = 'Spices';
      d.template.elements.push({ type: 'rect', id: 'r1', x: 0, y: 0, w: 10, h: 10 } as Template['elements'][number]);
      d.selection = ['r1'];
      d.values = { code: 'S-1' };
    });
    expect(doc.template.name).toBe('Spices');
    expect(doc.selection).toEqual(['r1']);
    expect(values()).toEqual({ code: 'S-1' });
    expect(doc.revision).toBe(1);
    store.undo();
    expect(store.getState().doc.name).toBe('Pantry jar');
    expect(store.getState().doc.elements).toHaveLength(1);
  });

  it('leaves the document untouched when the recipe throws', () => {
    const { host, openDesigner, values } = setup();
    const store = openDesigner(tpl('my/a', 'Pantry jar'));
    expect(() =>
      host.editOpenDocument('bad', (d) => {
        d.template.name = 'half';
        d.values = { code: 'nope' };
        throw new Error('boom');
      }),
    ).toThrow('boom');
    expect(store.getState().doc.name).toBe('Pantry jar');
    expect(store.getState().canUndo).toBe(false);
    expect(values()).toEqual({});
  });

  it('asks before printing, honours "allow this session", and reports no printer', async () => {
    const job = { template: tpl('pipes/flow', 'Pipe flow'), values: {}, copies: 3, title: 'Pipe flow' };
    const declined = setup({ confirm: { ok: false, allowSession: false } });
    await expect(declined.host.confirmAndPrint(job)).rejects.toMatchObject({ code: ErrorCode.Declined });
    expect(declined.printed).toEqual([]);

    const allowed = setup({ confirm: { ok: true, allowSession: true } });
    expect(await allowed.host.confirmAndPrint(job)).toEqual({ printed: 3 });
    expect(await allowed.host.confirmAndPrint(job)).toEqual({ printed: 3 });
    expect(allowed.confirmPrint).toHaveBeenCalledTimes(1);
    expect((await allowed.host.status()).agentPrinting).toBe('allowed');

    const off = setup({ connected: false });
    await expect(off.host.confirmAndPrint(job)).rejects.toMatchObject({ code: ErrorCode.PrinterUnavailable });
  });
});
