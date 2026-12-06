import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { RegistryPublisher, execRunner, safeRelativePath, type Runner } from '../src/registry/git.ts';

const tmp = mkdtempSync(join(tmpdir(), 'printr-reg-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const git = (args: string[], cwd?: string) => execRunner('git', args, cwd);

async function makeOrigin(): Promise<string> {
  const origin = join(tmp, 'origin.git');
  const seed = join(tmp, 'seed');
  await git(['init', '--quiet', '--bare', '--initial-branch=main', origin]);
  await git(['init', '--quiet', '--initial-branch=main', seed]);
  await git(['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '--quiet', '--allow-empty', '-m', 'init'], seed);
  await git(['push', '--quiet', origin, 'main'], seed);
  return origin;
}

describe('RegistryPublisher', () => {
  it('refuses paths that escape the clone', () => {
    for (const p of ['../x.json', '/etc/x', 'a//b', 'a/./b', 'a/../../b']) expect(() => safeRelativePath(p), p).toThrow(/unsafe/);
    expect(safeRelativePath('templates/kitchen/leftovers.json')).toBe('templates/kitchen/leftovers.json');
  });

  it('clones, commits on a publish branch, pushes, and opens a PR (gh faked)', async () => {
    const origin = await makeOrigin();
    const ghCalls: string[][] = [];
    const prs: unknown[] = [];
    const run: Runner = async (cmd, args, cwd) => {
      if (cmd === 'git') return git([...(args[0] === 'commit' ? ['-c', 'user.name=t', '-c', 'user.email=t@t'] : []), ...args], cwd);
      ghCalls.push([...args]);
      if (args[0] === 'api' && args[1] === 'user') return { stdout: 'someone\n', stderr: '' };
      if (args[0] === 'repo' && args[1] === 'clone') return git(['clone', '--quiet', origin, args[3]!]);
      if (args[0] === 'api') return { stdout: 'true\n', stderr: '' };
      if (args[0] === 'pr' && args[1] === 'list') return { stdout: JSON.stringify(prs), stderr: '' };
      if (args[0] === 'pr' && args[1] === 'create') {
        prs.push({ url: 'https://github.com/o/r/pull/1', headRepositoryOwner: { login: 'o' } });
        return { stdout: 'https://github.com/o/r/pull/1\n', stderr: '' };
      }
      throw new Error(`unexpected gh ${args.join(' ')}`);
    };
    const pub = new RegistryPublisher({ run, repo: 'o/r', cloneDir: join(tmp, 'clone') });
    const req = { slug: 'kitchen-leftovers', files: [{ path: 'templates/kitchen/leftovers.json', content: '{"a":1}' }], title: 'Add Leftovers', body: 'b', commitMessage: 'add leftovers' };
    const r = await pub.publish(req);
    expect(r).toEqual({ url: 'https://github.com/o/r/pull/1', branch: 'publish/kitchen-leftovers', existing: false });
    const pushed = (await git(['--git-dir', origin, 'show', 'publish/kitchen-leftovers:templates/kitchen/leftovers.json'])).stdout;
    expect(pushed).toBe('{"a":1}\n');
    expect(ghCalls.find((c) => c[1] === 'create')).toEqual(expect.arrayContaining(['--head', 'o:publish/kitchen-leftovers', '--title', 'Add Leftovers']));
    expect(readFileSync(join(tmp, 'clone', 'templates/kitchen/leftovers.json'), 'utf8')).toBe('{"a":1}\n');
    // Publishing again (e.g. after edits) updates the same branch and reuses the open PR.
    const again = await pub.publish({ ...req, files: [{ path: req.files[0]!.path, content: '{"a":2}' }] });
    expect(again).toEqual({ url: 'https://github.com/o/r/pull/1', branch: 'publish/kitchen-leftovers', existing: true });
    expect((await git(['--git-dir', origin, 'show', 'publish/kitchen-leftovers:templates/kitchen/leftovers.json'])).stdout).toBe('{"a":2}\n');
  });
});
