/**
 * Turning a user's label into a registry contribution (docs/registry.md "Contributing"):
 * id `<category>/<slug>`, file `templates/<id>.json`, meta author/version/licence, values stripped by core.
 */
import { documentPath, preparePublish, type Issue, type Template } from '@p1l/core';
import type { PublishRequest } from '@/platform/registry-native';

export interface PublishForm {
  name: string;
  category: string;
  slug: string;
  description: string;
  tags: string[];
  author: string;
}

export interface PublishDraft {
  ok: boolean;
  /** The exact file that would be published (when ok). */
  value?: Template;
  issues: Issue[];
  id: string;
  path: string;
  /** Version written into meta: "1" for new, previous + 1 for an update. */
  version: string;
  isUpdate: boolean;
}

export function slugify(s: string): string {
  return (
    s
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48)
      .replace(/-+$/, '') || 'label'
  );
}

/** Next meta.version: integer bump of the published one, else "1". Non-numeric versions get ".1" appended. */
export function nextVersion(previous: string | undefined): string {
  if (!previous) return '1';
  const n = Number.parseInt(previous, 10);
  return String(n) === previous.trim() ? String(n + 1) : `${previous}.1`;
}

/** Initial form values from the label being published. */
export function initialForm(t: Template, author: string, categories: readonly { id: string }[]): PublishForm {
  const fromId = t.id.includes('/') ? t.id.split('/')[0] : undefined;
  const known = (c: string | undefined) => (c && categories.some((k) => k.id === c) ? c : undefined);
  return {
    name: t.name,
    category: known(t.category) ?? known(fromId) ?? categories[0]?.id ?? 'misc',
    slug: slugify(t.name),
    description: t.description ?? '',
    tags: t.tags ?? [],
    author,
  };
}

/**
 * Build the registry file. `existing` is the template already published under the same id (an update bumps its
 * version). Never mutates `t`.
 */
export function buildDraft(t: Template, form: PublishForm, existing?: Template, opts: { keepValues?: boolean } = {}): PublishDraft {
  const id = `${form.category}/${form.slug}`;
  const version = nextVersion(existing?.meta?.version);
  const { $schema: _s, description: _d, tags: _t, meta: oldMeta, ...rest } = t;
  const doc: Template = { ...rest, id, name: form.name.trim(), category: form.category };
  if (form.description.trim()) doc.description = form.description.trim();
  if (form.tags.length) doc.tags = form.tags;
  // git history is the record: created/updated are not published
  const { created: _c, updated: _u, ...keep } = oldMeta ?? {};
  const meta = { ...keep, author: form.author.trim(), version };
  const res = preparePublish(doc, { meta, ...(opts.keepValues ? { keepValues: true } : {}) });
  const issues = [...res.issues];
  if (!form.author.trim()) issues.unshift({ path: 'meta.author', message: 'Sign in to GitHub so your login can be the author', severity: 'error' });
  if (!/^[a-z0-9][a-z0-9-]*$/.test(form.slug)) issues.unshift({ path: 'id', message: 'File name: lowercase letters, digits and dashes', severity: 'error' });
  const ok = res.ok && !issues.some((i) => i.severity === 'error');
  return { ok, ...(ok && res.value ? { value: res.value } : {}), issues, id, path: documentPath('template', id), version, isUpdate: !!existing };
}

export function buildRequest(d: PublishDraft, mode: 'pr' | 'push'): Omit<PublishRequest, 'repo'> {
  if (!d.value) throw new Error('nothing to publish');
  const verb = d.isUpdate ? 'Update' : 'Add';
  return {
    files: [{ path: d.path, content: `${JSON.stringify(d.value, null, 2)}\n` }],
    message: `${verb} template: ${d.value.name}${d.isUpdate ? ` (v${d.version})` : ''}`,
    body: [
      `${verb}s \`${d.path}\` from the PrintR app.`,
      d.value.description ? `\n${d.value.description}` : '',
      '\nFilled-in values were removed before publishing. Licence: CC0-1.0.',
    ].join(''),
    mode,
  };
}

/** Human wording for a core issue path ("fields[2].default" → "Field 3"). */
export function issueWhere(path: string, t: Template | undefined): string {
  const f = /^fields\[(\d+)\]/.exec(path);
  if (f) {
    const field = t?.fields?.[Number(f[1])];
    return field ? `Field “${field.label || field.id}”` : `Field ${Number(f[1]) + 1}`;
  }
  const e = /^elements\[(\d+)\]/.exec(path);
  if (e) return `Element ${Number(e[1]) + 1}`;
  if (path.startsWith('meta.author')) return 'Author';
  if (path === 'id') return 'File name';
  if (path.startsWith('samples')) return 'Samples';
  return path || 'Label';
}

/** "code: detail" publisher errors → friendly text. */
export function describePublishError(e: unknown): string {
  const msg = String((e as Error)?.message ?? e);
  const [code, ...rest] = msg.split(':');
  const detail = rest.join(':').trim();
  if (code === 'not-installed') return `${detail || 'git or the GitHub CLI'} isn't installed. Install it, run “gh auth login”, then try again.`;
  if (code === 'no-repo' || code === 'invalid-repo') return 'Set your template repo in Settings › Template sources first.';
  if (code === 'invalid-path') return `That file name isn't allowed (${detail}).`;
  if (code === 'command-failed') return `GitHub said no: ${detail || 'the command failed'}`;
  return msg;
}
