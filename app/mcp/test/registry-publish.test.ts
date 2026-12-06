/**
 * publish_template end to end, offline: real core preparePublish + `registry build`, a real git clone of a local bare
 * "GitHub" repo, gh faked. Proves the two-step confirm, dependency copying and what lands on the PR branch.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { AppBridge } from '../src/bridge.ts';
import { createServer } from '../src/index.ts';
import { RegistryPublisher, execRunner, type Runner } from '../src/registry/git.ts';

const repoRoot = resolve(import.meta.dirname, '../../..');
const tmp = mkdtempSync(join(tmpdir(), 'printr-pub-'));
const git = (args: string[], cwd?: string) => execRunner('git', args, cwd);
const registryJson = JSON.stringify({ name: 'Test', categories: [{ id: 'plumbing', name: 'Plumbing' }] }, null, 2);

afterAll(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  rmSync(tmp, { recursive: true, force: true });
});

describe('publish_template (offline end to end)', () => {
  it('previews, refuses without the token, then opens a PR with the template, its deps, previews and index', async () => {
    const origin = join(tmp, 'origin.git');
    const seed = join(tmp, 'seed');
    await git(['init', '--quiet', '--bare', '--initial-branch=main', origin]);
    await git(['init', '--quiet', '--initial-branch=main', seed]);
    writeFileSync(join(seed, 'registry.json'), registryJson);
    await git(['add', '.'], seed);
    await git(['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '--quiet', '-m', 'init'], seed);
    await git(['push', '--quiet', origin, 'main'], seed);

    vi.stubEnv('PRINTR_REGISTRIES', 'o/r');
    vi.stubGlobal('fetch', async (url: URL) =>
      new URL(url).pathname.endsWith('/registry.json') ? new Response(registryJson) : new Response('', { status: 404 }));
    const gh: string[][] = [];
    const run: Runner = async (cmd, args, cwd) => {
      if (cmd === 'git') return git([...(args[0] === 'commit' ? ['-c', 'user.name=t', '-c', 'user.email=t@t'] : []), ...args], cwd);
      gh.push([...args]);
      if (args[0] === 'api' && args[1] === 'user') return { stdout: 'tester\n', stderr: '' };
      if (args[0] === 'repo' && args[1] === 'clone') return git(['clone', '--quiet', origin, args[3]!]);
      if (args[0] === 'api') return { stdout: 'true\n', stderr: '' };
      if (args[0] === 'pr' && args[1] === 'list') return { stdout: '[]', stderr: '' };
      if (args[0] === 'pr' && args[1] === 'create') return { stdout: 'https://github.com/o/r/pull/7\n', stderr: '' };
      throw new Error(`unexpected gh ${args.join(' ')}`);
    };
    const publisher = new RegistryPublisher({ repo: 'o/r', cloneDir: join(tmp, 'clone'), run });
    const bridge = new AppBridge({ port: 20000 + Math.floor(Math.random() * 20000) });
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 't', version: '0' });
    await Promise.all([createServer({ bridge, repoRoot, libraryRoot: join(repoRoot, 'library'), publisherFor: () => publisher }).connect(a), client.connect(b)]);
    const call = async (args: Record<string, unknown>) => {
      const r = await client.callTool({ name: 'publish_template', arguments: args });
      return { isError: r.isError === true, text: (r.content as { type: string; text?: string }[]).filter((c) => c.type === 'text').map((c) => c.text).join('\n') };
    };

    const preview = await call({ id: 'plumbing/pipe-flow' });
    expect(preview.isError, preview.text).toBe(false);
    expect(preview.text).toMatch(/READY TO PUBLISH \(nothing sent yet\)/);
    expect(preview.text).toMatch(/File: templates\/plumbing\/pipe-flow\.json \(new, v1\)/);
    expect(preview.text).toMatch(/Also adds .*layouts\/full\.json/);
    expect(preview.text).toContain('"author": "tester"');
    const token = /confirm_token: "([0-9a-f]+)"/.exec(preview.text)![1];
    expect(gh.filter((g) => g[0] !== 'api')).toEqual([]); // the preview touched nothing

    expect((await call({ id: 'plumbing/pipe-flow', confirm: true })).text).toMatch(/confirm_token doesn't match/);

    const done = await call({ id: 'plumbing/pipe-flow', confirm: true, confirm_token: token });
    expect(done.isError, done.text).toBe(false);
    expect(done.text).toMatch(/Opened a pull request: https:\/\/github.com\/o\/r\/pull\/7/);

    const tree = (await git(['ls-tree', '-r', '--name-only', 'publish/plumbing-pipe-flow'], origin)).stdout.split('\n');
    expect(tree).toEqual(expect.arrayContaining(['registry.json', 'index.json', 'templates/plumbing/pipe-flow.json', 'layouts/full.json']));
    expect(tree.some((p) => p.startsWith('previews/') && p.endsWith('.png'))).toBe(true);
    const index = JSON.parse((await git(['show', 'publish/plumbing-pipe-flow:index.json'], origin)).stdout);
    expect(index.entries.find((e: { id?: string }) => e.id === 'plumbing/pipe-flow')).toMatchObject({ kind: 'template', version: '1', license: 'CC0-1.0' });

    await client.close();
    await bridge.stop();
  }, 90_000);

  it("the user's own registry: keeps defaults and samples, commits straight to main", async () => {
    const origin = join(tmp, 'mine.git');
    const seed = join(tmp, 'mine-seed');
    await git(['init', '--quiet', '--bare', '--initial-branch=main', origin]);
    await git(['init', '--quiet', '--initial-branch=main', seed]);
    writeFileSync(join(seed, 'registry.json'), registryJson);
    await git(['add', '.'], seed);
    await git(['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '--quiet', '-m', 'init'], seed);
    await git(['push', '--quiet', origin, 'main'], seed);

    vi.stubEnv('PRINTR_REGISTRIES', '');
    vi.stubEnv('PRINTR_MY_REGISTRIES', 'o/mine');
    vi.stubGlobal('fetch', async (url: URL) =>
      new URL(url).pathname.endsWith('/registry.json') ? new Response(registryJson) : new Response('', { status: 404 }));
    const gh: string[][] = [];
    const run: Runner = async (cmd, args, cwd) => {
      if (cmd === 'git') return git([...(args[0] === 'commit' ? ['-c', 'user.name=t', '-c', 'user.email=t@t'] : []), ...args], cwd);
      gh.push([...args]);
      if (args[0] === 'api' && args[1] === 'user') return { stdout: 'tester\n', stderr: '' };
      if (args[0] === 'repo' && args[1] === 'clone') return git(['clone', '--quiet', origin, args[3]!]);
      if (args[0] === 'api') return { stdout: 'true\n', stderr: '' };
      throw new Error(`unexpected gh ${args.join(' ')}`);
    };
    const bridge = new AppBridge({ port: 20000 + Math.floor(Math.random() * 20000) });
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 't', version: '0' });
    await Promise.all([
      createServer({ bridge, repoRoot, libraryRoot: join(repoRoot, 'library'), publisherFor: (t) => new RegistryPublisher({ ...t, run }) }).connect(a),
      client.connect(b),
    ]);
    const call = async (args: Record<string, unknown>) => {
      const r = await client.callTool({ name: 'publish_template', arguments: args });
      return { isError: r.isError === true, text: (r.content as { type: string; text?: string }[]).filter((c) => c.type === 'text').map((c) => c.text).join('\n') };
    };

    const preview = await call({ id: 'plumbing/pipe-flow' });
    expect(preview.isError, preview.text).toBe(false);
    expect(preview.text).toMatch(/committed straight to main by tester \(your registry: defaults and samples kept/);
    expect(preview.text).not.toMatch(/Stripped:/);
    const token = /confirm_token: "([0-9a-z]+)"/.exec(preview.text)![1];
    const done = await call({ id: 'plumbing/pipe-flow', confirm: true, confirm_token: token });
    expect(done.isError, done.text).toBe(false);
    expect(done.text).toMatch(/Published plumbing\/pipe-flow straight to o\/mine main: https:\/\/github.com\/o\/mine\/commit\/[0-9a-f]{40}/);
    expect(gh.some((g) => g[0] === 'pr')).toBe(false);

    const published = JSON.parse((await git(['show', 'main:templates/plumbing/pipe-flow.json'], origin)).stdout);
    const original = JSON.parse(readFileSync(join(repoRoot, 'library/templates/plumbing/pipe-flow.json'), 'utf8'));
    expect(published.samples).toEqual(original.samples);
    expect(published.fields).toEqual(original.fields);
    expect(JSON.parse((await git(['show', 'main:registry.json'], origin)).stdout).keepValues).toBe(true);
    expect((await git(['show', 'main:index.json'], origin)).stdout).toContain('plumbing/pipe-flow');

    await client.close();
    await bridge.stop();
  }, 90_000);
});
