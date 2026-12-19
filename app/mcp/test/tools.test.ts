import { resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { AppBridge } from '../src/bridge.ts';
import { createServer } from '../src/index.ts';
import { PROTOCOL_VERSION, WS_PATH, ErrorCode, type HostMethod, type RpcRequest } from '../src/shared/protocol.ts';

const repoRoot = resolve(import.meta.dirname, '../../..');
const libraryRoot = resolve(import.meta.dirname, 'fixtures/library');

let bridge: AppBridge;
let client: Client;
let appSocket: WebSocket | undefined;

beforeEach(async () => {
  bridge = new AppBridge({ port: 20000 + Math.floor(Math.random() * 20000) });
  await bridge.start();
  const server = createServer({ bridge, repoRoot, libraryRoot });
  const [a, b] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: 'test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
});

afterEach(async () => {
  appSocket?.terminate();
  appSocket = undefined;
  await client.close();
  await bridge.stop();
});

type Handler = (params: never) => unknown;

/** A fake PrintR app: answers host methods from a handler table (missing → MethodNotFound). */
async function fakeApp(handlers: Partial<Record<HostMethod, Handler>>): Promise<void> {
  const ws = new WebSocket(`ws://127.0.0.1:${bridge.port}${WS_PATH}`);
  appSocket = ws;
  await new Promise((r) => ws.once('open', r));
  const welcomed = new Promise((r) => ws.once('message', r));
  ws.send(JSON.stringify({ jsonrpc: '2.0', id: 'h', method: 'hello', params: { protocol: PROTOCOL_VERSION, app: { kind: 'desktop', name: 'Fake PrintR', version: '0', instanceId: 'fake' } } }));
  await welcomed;
  ws.on('message', async (raw) => {
    const req = JSON.parse(String(raw)) as RpcRequest;
    const h = handlers[req.method as HostMethod];
    try {
      if (!h) throw { code: ErrorCode.MethodNotFound, message: `no ${req.method}` };
      ws.send(JSON.stringify({ jsonrpc: '2.0', id: req.id, result: await h(req.params as never) }));
    } catch (e) {
      ws.send(JSON.stringify({ jsonrpc: '2.0', id: req.id, error: e }));
    }
  });
  for (let i = 0; i < 100 && bridge.list().length === 0; i++) await new Promise((r) => setTimeout(r, 10));
}

async function call(name: string, args: Record<string, unknown> = {}) {
  const r = await client.callTool({ name, arguments: args });
  const content = r.content as { type: string; text?: string }[];
  return { isError: r.isError === true, text: content.filter((c) => c.type === 'text').map((c) => c.text).join('\n'), images: content.filter((c) => c.type === 'image').length };
}

const template = {
  schema: 'p1l-template/1', id: 'agent/test', name: 'Test', media: { size: '30x50' },
  elements: [{ id: 'title', type: 'text', text: 'HELLO', x: 8, y: 8, w: 368, h: 64, size: 40 }],
};

describe('local tools', () => {
  it('lists every tool with a description', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual(expect.arrayContaining(['get_authoring_guide', 'render_preview', 'save_template', 'edit_open_document', 'print_label']));
    for (const t of tools) expect(t.description?.length).toBeGreaterThan(20);
  });

  it('serves the authoring guide from the repo docs', async () => {
    expect((await call('get_authoring_guide')).text).toMatch(/384/);
    expect((await call('get_authoring_guide', { topic: 'schema' })).text).toMatch(/p1l-template\/1/);
  });

  it('validates with exact paths', async () => {
    expect((await call('validate_template', { template })).text).toMatch(/^Valid/);
    const bad = await call('validate_template', { template: { ...template, elements: [{ id: 'x', type: 'text' }] } });
    expect(bad.text).toMatch(/Invalid[\s\S]*elements\[0\]/);
  });

  it('lists the bundled library from disk and reports broken files', async () => {
    const r = await call('list_templates', { source: 'bundled', query: 'pipe' });
    expect(r.text).toMatch(/test\/pipe-tag: Pipe Tag/);
    expect(r.text).toMatch(/broken\.json/);
    expect((await call('get_template', { id: 'test/pipe-tag' })).text).toMatch(/"L-001"/);
  });

  it('renders the exact print image', async () => {
    const r = await call('render_preview', { id: 'test/pipe-tag', sample: 'Long values' });
    expect(r.isError).toBe(false);
    expect(r.images).toBe(1);
    expect(r.text).toMatch(/384 × 240 dots/);
  });

  it('warns when text does not fit', async () => {
    const tight = { ...template, elements: [{ id: 'title', type: 'text', text: 'Supercalifragilistic expialidocious', x: 8, y: 8, w: 80, h: 30, size: 40, maxLines: 1 }] };
    const r = await call('render_preview', { template: tight });
    expect(r.images).toBe(1);
    expect(r.text).toMatch(/text "title" doesn't fit/);
  });

  it('asks for exactly one render source', async () => {
    const r = await call('render_preview', {});
    expect(r).toMatchObject({ isError: true });
    expect(r.text).toMatch(/InvalidParams: give exactly one/);
  });

  it('explains how to connect the app when an app tool runs without one', async () => {
    const r = await call('app_status');
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/NoApp: .*Settings › Agent link/);
  });
});

describe('app tools over the Agent link', () => {
  it('saves a validated template into the agent collection', async () => {
    const saved: unknown[] = [];
    await fakeApp({ saveLabel: (p: { template: unknown; collection?: string }) => { saved.push(p); return { id: 'lbl-1', created: true }; } });
    const r = await call('save_template', { template });
    expect(r.text).toMatch(/Saved new label lbl-1 in Fake PrintR/);
    expect(saved).toEqual([{ template }]);
  });

  it('does not send an invalid template to the app', async () => {
    let called = false;
    await fakeApp({ saveLabel: () => { called = true; return { id: 'x', created: true }; } });
    const r = await call('save_template', { template: { ...template, media: { size: '99x99' } } });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/InvalidTemplate: .*media\.size/s);
    expect(called).toBe(false);
  });

  it('relays edits and app errors with their codes', async () => {
    await fakeApp({
      applyEdits: (p: { ops: unknown[]; label?: string }) => ({
        document: { labelId: 'lbl-1', template, selection: ['title'], dirty: true, values: {}, revision: 7, ops: p.ops },
      }),
      openLabel: () => { throw { code: ErrorCode.NotFound, message: 'no label "nope"' }; },
    });
    const ok = await call('edit_open_document', { ops: [{ op: 'select', ids: ['title'] }], label: 'Select title', preview: false });
    expect(ok.text).toMatch(/Applied 1 op\(s\)\. Open document: "Test" \(saved label lbl-1, unsaved changes\), revision 7/);
    const missing = await call('open_in_app', { id: 'nope' });
    expect(missing).toMatchObject({ isError: true });
    expect(missing.text).toBe('NotFound: no label "nope"');
  });

  it('merges saved labels into list_templates', async () => {
    await fakeApp({ listLabels: () => ({ labels: [{ id: 'lbl-1', source: 'saved', name: 'My tag', media: '30x50', collection: 'agent' }] }) });
    expect((await call('list_templates')).text).toMatch(/Saved in the app \(1\):\n- lbl-1: My tag \[30x50\] \(agent\)/);
  });

  it('saves a preset through the app', async () => {
    const sent: unknown[] = [];
    await fakeApp({ savePreset: (p: unknown) => { sent.push(p); return { id: 'p/1', created: true }; } });
    const r = await call('save_preset', { id: 'lbl-1', name: 'Zofran', values: { med: 'Zofran' } });
    expect(r.text).toBe('Saved new preset "Zofran" (p/1) for lbl-1 in Fake PrintR.');
    expect(sent).toEqual([{ labelId: 'lbl-1', name: 'Zofran', values: { med: 'Zofran' } }]);
  });

  it('prints through the app, never with both id and template', async () => {
    await fakeApp({ print: (p: { copies?: number }) => ({ printed: p.copies ?? 1 }) });
    expect((await call('print_label', { id: 'lbl-1', copies: 2 })).text).toBe('Printed 2 label(s).');
    expect((await call('print_label', { id: 'lbl-1', template })).isError).toBe(true);
  });
});
