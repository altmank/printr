import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppBridge } from '../src/bridge.ts';
import { createServer } from '../src/index.ts';
import { RegistryPublisher } from '../src/registry/git.ts';

const repoRoot = resolve(import.meta.dirname, '../../..');
const libraryRoot = resolve(import.meta.dirname, 'fixtures/library');

const jar = JSON.stringify({
  schema: 'p1l-template/1', id: 'kitchen/jar', name: 'Jar', category: 'kitchen', media: { size: '30x50' },
  elements: [{ id: 'title', type: 'text', text: 'JAR', x: 8, y: 8, w: 368, h: 64, size: 40 }],
});
const files: Record<string, string> = {
  'index.json': JSON.stringify({
    schema: 'p1l-registry/1', name: 'Test registry', categories: [{ id: 'kitchen', name: 'Kitchen' }],
    entries: [{ kind: 'template', id: 'kitchen/jar', path: 'templates/kitchen/jar.json', sha256: createHash('sha256').update(jar).digest('hex'), version: '3', title: 'Jar label', category: 'kitchen', tags: ['pantry'], sizes: ['30x50'] }],
  }),
  'templates/kitchen/jar.json': jar,
};

let bridge: AppBridge;
let client: Client;
const ghCalls: string[][] = [];
// Fake gh: signed in, and records anything else so a test can prove nothing was pushed.
const publisher = new RegistryPublisher({
  repo: 'o/r', cloneDir: 'unused',
  run: async (cmd, args) => {
    if (cmd === 'gh' && args[0] === 'api' && args[1] === 'user') return { stdout: 'someone\n', stderr: '' };
    ghCalls.push([cmd, ...args]);
    throw new Error('no network in tests');
  },
});

beforeEach(async () => {
  vi.stubEnv('PRINTR_REGISTRIES', 'o/r');
  vi.stubGlobal('fetch', async (url: URL) => {
    const path = decodeURIComponent(new URL(url).pathname).split('/main/')[1] ?? '';
    const body = files[path];
    return new Response(body ?? 'nope', { status: body === undefined ? 404 : 200 });
  });
  bridge = new AppBridge({ port: 20000 + Math.floor(Math.random() * 20000) });
  await bridge.start();
  const [a, b] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: 'test', version: '0' });
  await Promise.all([createServer({ bridge, repoRoot, libraryRoot, publisherFor: () => publisher }).connect(a), client.connect(b)]);
});

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await client.close();
  await bridge.stop();
});

async function call(name: string, args: Record<string, unknown> = {}) {
  const r = await client.callTool({ name, arguments: args });
  const content = r.content as { type: string; text?: string }[];
  return { isError: r.isError === true, text: content.filter((c) => c.type === 'text').map((c) => c.text).join('\n'), images: content.filter((c) => c.type === 'image').length };
}

describe('registry tools', () => {
  it('lists registry templates with registry: ids', async () => {
    const r = await call('list_registry', { query: 'pantry' });
    expect(r.text).toMatch(/registry:kitchen\/jar: Jar label \[30x50\] v3/);
  });

  it('fetches and renders a registry template by registry: id, checking its hash', async () => {
    expect((await call('get_template', { id: 'registry:kitchen/jar' })).text).toMatch(/^Registry template registry:kitchen\/jar/);
    const r = await call('render_preview', { id: 'registry:kitchen/jar' });
    expect(r.images).toBe(1);
    files['templates/kitchen/jar.json'] = jar.replace('JAR', 'TAMPERED');
    const bad = await call('get_template', { id: 'registry:kitchen/jar' });
    expect(bad.text).toMatch(/doesn't match its index hash/);
    files['templates/kitchen/jar.json'] = jar;
  });

  it('has no built-in registry: refuses clearly when none is configured', async () => {
    vi.stubEnv('PRINTR_REGISTRIES', '');
    vi.stubEnv('PRINTR_REGISTRY_REPO', '');
    expect((await call('list_registry')).text).toMatch(/^No template registry is configured/);
    const pub = await call('publish_template', { id: 'test/pipe-tag', category: 'kitchen' });
    expect(pub.isError).toBe(true);
    expect(pub.text).toMatch(/No template registry is configured/);
    expect((await call('get_template', { id: 'registry:kitchen/jar' })).text).toMatch(/No template registry is configured/);
    // An explicit registry argument works without any configuration.
    expect((await call('list_registry', { registry: 'https://github.com/o/r' })).text).toMatch(/registry:kitchen\/jar/);
  });

  it('refuses to publish without a matching confirm_token', async () => {
    const r = await call('publish_template', { id: 'test/pipe-tag', category: 'kitchen', confirm: true, confirm_token: 'wrong' });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/confirm_token doesn't match|preparePublish/);
    expect(ghCalls).toEqual([]);
  });
});
