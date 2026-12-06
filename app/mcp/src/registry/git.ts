/**
 * Publishing to a user-configured template registry (a GitHub repo) with git and gh, run on the PC. Never through a shell: every argument
 * goes to execFile as-is, so template names can't inject commands.
 */
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { AgentError, ErrorCode } from '../shared/protocol.ts';


export interface RunResult {
  readonly stdout: string;
  readonly stderr: string;
}

export type Runner = (cmd: 'git' | 'gh', args: readonly string[], cwd?: string) => Promise<RunResult>;

export const execRunner: Runner = (cmd, args, cwd) =>
  new Promise((resolvePromise, reject) => {
    execFile(cmd, args as string[], { cwd, windowsHide: true, timeout: 120_000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        const code = (err as NodeJS.ErrnoException).code;
        const msg = code === 'ENOENT'
          ? `${cmd} is not installed or not on PATH`
          : `${cmd} ${args.slice(0, 2).join(' ')} failed: ${(stderr || err.message).trim().split('\n').slice(-3).join(' ')}`;
        reject(new AgentError(ErrorCode.Unsupported, msg));
      } else {
        resolvePromise({ stdout: String(stdout), stderr: String(stderr) });
      }
    });
  });

/** One file to write into the clone, relative to its root. */
export interface RegistryFile {
  readonly path: string;
  /** Text (a trailing newline is added) or raw bytes (assets). */
  readonly content: string | Uint8Array;
}

export interface PublishRequest {
  /** Branch-safe slug, e.g. `kitchen-leftovers`. */
  readonly slug: string;
  readonly files: readonly RegistryFile[];
  readonly title: string;
  readonly body: string;
  readonly commitMessage: string;
  /** Runs in the clone after the files are written and before the commit (e.g. `registry build`). */
  readonly prepare?: (cloneDir: string) => Promise<void>;
  /** Commit straight to the registry's branch (needs push access) instead of opening a pull request. */
  readonly direct?: boolean;
}

export interface PublishResult {
  readonly url: string;
  readonly branch: string;
  readonly existing: boolean;
  /** Pushed straight to the registry's branch; `url` is the commit. */
  readonly direct?: boolean;
}

export interface PublisherOptions {
  /** GitHub `owner/name` of the registry (from the user's configured registry; there is no default). */
  readonly repo: string;
  /** The registry's branch (default `main`). */
  readonly branch?: string;
  readonly run?: Runner;
  /** A persistent clone to reuse. Default: a fresh temporary clone per publish, deleted afterwards. */
  readonly cloneDir?: string;
}

/** Relative path that stays inside the clone (no `..`, no absolute paths, forward slashes only). */
export function safeRelativePath(path: string): string {
  if (!/^[a-z0-9][a-z0-9._/-]*$/i.test(path) || path.split('/').some((p) => p === '' || p === '.' || p === '..')) {
    throw new AgentError(ErrorCode.InvalidParams, `unsafe registry path "${path}"`);
  }
  return path;
}

export class RegistryPublisher {
  private readonly run: Runner;
  readonly repo: string;
  readonly branch: string;
  private readonly fixedCloneDir: string | undefined;
  private cloneDir = '';

  constructor(opts: PublisherOptions) {
    if (!/^[\w.-]+\/[\w.-]+$/.test(opts.repo)) throw new AgentError(ErrorCode.InvalidParams, `bad registry repo "${opts.repo}" (want owner/name)`);
    this.run = opts.run ?? execRunner;
    this.repo = opts.repo;
    this.branch = opts.branch ?? 'main';
    this.fixedCloneDir = opts.cloneDir;
  }

  /** The GitHub login gh is signed in as. */
  async login(): Promise<string> {
    try {
      return (await this.run('gh', ['api', 'user', '--jq', '.login'])).stdout.trim();
    } catch (e) {
      throw new AgentError(ErrorCode.Unauthorized, `gh is not signed in (${(e as Error).message}). Ask the user to run \`gh auth login\`.`);
    }
  }

  /** Clone (into the fixed dir on first use, else a fresh temp dir), then fetch. Returns the clone path. */
  async sync(): Promise<string> {
    const dir = (this.cloneDir = this.fixedCloneDir ?? join(await mkdtemp(join(tmpdir(), 'printr-registry-')), 'clone'));
    if (!existsSync(join(dir, '.git'))) {
      await mkdir(dirname(dir), { recursive: true });
      await this.run('gh', ['repo', 'clone', this.repo, dir, '--', '--quiet']);
    }
    await this.run('git', ['fetch', '--quiet', 'origin', this.branch], dir);
    return dir;
  }

  /** `origin` if the user can push to the registry, else their fork (created on first publish). */
  private async pushRemote(login: string): Promise<{ remote: string; owner: string }> {
    const canPush = (await this.run('gh', ['api', `repos/${this.repo}`, '--jq', '.permissions.push'])).stdout.trim() === 'true';
    if (canPush) return { remote: 'origin', owner: this.repo.split('/')[0]! };
    const remotes = (await this.run('git', ['remote'], this.cloneDir)).stdout.split(/\s+/);
    if (!remotes.includes('fork')) {
      await this.run('gh', ['repo', 'fork', this.repo, '--remote', '--remote-name', 'fork'], this.cloneDir);
    }
    return { remote: 'fork', owner: login };
  }

  /** Write files on a fresh branch from the registry's main, push, and open (or reuse) the pull request. */
  async publish(req: PublishRequest): Promise<PublishResult> {
    try {
      return await this.publishInClone(req);
    } finally {
      if (!this.fixedCloneDir && this.cloneDir) await rm(dirname(this.cloneDir), { recursive: true, force: true }).catch(() => {});
    }
  }

  private async publishInClone(req: PublishRequest): Promise<PublishResult> {
    if (!/^[a-z0-9][a-z0-9-]{0,80}$/.test(req.slug)) throw new AgentError(ErrorCode.InvalidParams, `bad slug "${req.slug}"`);
    const login = await this.login();
    const dir = await this.sync();
    if (req.direct) return this.publishDirect(req, dir);
    const { remote, owner } = await this.pushRemote(login);
    const branch = `publish/${req.slug}`;
    await this.run('git', ['switch', '--quiet', '--force-create', branch, `origin/${this.branch}`], dir);
    await this.run('git', ['clean', '--quiet', '--force', '-d'], dir); // leftovers of an earlier, failed publish
    await this.writeAndCommit(req, dir);
    await this.run('git', ['push', '--quiet', '--force', '-u', remote, branch], dir);

    const head = `${owner}:${branch}`;
    const open = (await this.run('gh', ['pr', 'list', '--repo', this.repo, '--head', branch, '--state', 'open', '--json', 'url,headRepositoryOwner'])).stdout;
    const hit = (JSON.parse(open || '[]') as { url: string; headRepositoryOwner?: { login: string } }[])
      .find((p) => !p.headRepositoryOwner || p.headRepositoryOwner.login === owner);
    if (hit) return { url: hit.url, branch, existing: true };
    const created = await this.run('gh', ['pr', 'create', '--repo', this.repo, '--base', this.branch, '--head', head, '--title', req.title, '--body', req.body]);
    const url = created.stdout.trim().split('\n').pop() ?? '';
    return { url, branch, existing: false };
  }

  /** Write the files, run `prepare`, and commit everything that changed. */
  private async writeAndCommit(req: PublishRequest, dir: string): Promise<void> {
    const root = resolve(dir);
    for (const f of req.files) {
      const full = resolve(root, safeRelativePath(f.path));
      if (!full.startsWith(root + sep)) throw new AgentError(ErrorCode.InvalidParams, `unsafe registry path "${f.path}"`);
      await mkdir(dirname(full), { recursive: true });
      await writeFile(full, typeof f.content !== 'string' ? f.content : f.content.endsWith('\n') ? f.content : `${f.content}\n`);
    }
    await req.prepare?.(dir);
    // Our own clone, freshly reset to the registry's branch: everything changed belongs to this publish.
    await this.run('git', ['add', '--all'], dir);
    const staged = (await this.run('git', ['diff', '--cached', '--name-only'], dir)).stdout.trim();
    if (!staged) throw new AgentError(ErrorCode.InvalidParams, 'nothing to publish: the registry already has exactly this template');
    await this.run('git', ['commit', '--quiet', '-m', req.commitMessage], dir);
  }

  /** Commit on top of the registry's branch and push it (fast-forward only, never forced). */
  private async publishDirect(req: PublishRequest, dir: string): Promise<PublishResult> {
    const canPush = (await this.run('gh', ['api', `repos/${this.repo}`, '--jq', '.permissions.push'])).stdout.trim() === 'true';
    if (!canPush) throw new AgentError(ErrorCode.Unauthorized, `you can't push to ${this.repo}; publish as a pull request instead (mode: "pr")`);
    await this.run('git', ['switch', '--quiet', '--force-create', `publish-direct/${req.slug}`, `origin/${this.branch}`], dir);
    await this.run('git', ['clean', '--quiet', '--force', '-d'], dir);
    await this.writeAndCommit(req, dir);
    try {
      await this.run('git', ['push', '--quiet', 'origin', `HEAD:refs/heads/${this.branch}`], dir);
    } catch (e) {
      throw new AgentError(ErrorCode.Unsupported, `push to ${this.repo} ${this.branch} was refused (${(e as Error).message.trim()}); someone else pushed first? Preview again and retry.`);
    }
    const sha = (await this.run('git', ['rev-parse', 'HEAD'], dir)).stdout.trim();
    return { url: `https://github.com/${this.repo}/commit/${sha}`, branch: this.branch, existing: false, direct: true };
  }
}
