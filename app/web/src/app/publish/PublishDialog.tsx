/**
 * "Publish to library" (desktop app only): sends a label to one of the user's own template registries (a GitHub repo
 * they added in Settings › Template sources), using their own `gh` login. There is no default repo: with no GitHub
 * source the dialog explains how to add one and publishes nothing. Shows exactly what will be published (values stripped by core) before sending.
 *
 * Open it from anywhere with `openPublish(template)`; `<PublishHost />` is mounted once in App.
 */
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { Template } from '@p1l/core';
import { AlertTriangle, CheckCircle2, ExternalLink, GitPullRequest, RefreshCw, UploadCloud } from 'lucide-react';
import { getPlatform } from '@/platform';
import type { PublishResult, PublishStatus, TemplatePublisher } from '@/platform/registry-native';
import { Badge, Button, Dialog, Field, LabelThumb, Segmented, Select, TextArea, TextField, toast } from '@/ui';
import { catalog } from '@/library/catalog';
import { useRegistryLibrary } from '@/app/registry/service';
import { githubRepoOf, isMyRepo, useTemplateSources } from '@/app/registry/sources';
import { routes } from '@/app/routes';
import { useThumbnail, labelDims } from '@/render';
import { buildDraft, buildRequest, describePublishError, initialForm, issueWhere, slugify, type PublishForm } from './publish';
import s from './Publish.module.css';

// ------------------------------------------------------------------ open from anywhere

let current: Template | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** True when this app can publish (the desktop app). Hide the menu entry otherwise. */
export function canPublish(): boolean {
  return !!getPlatform().publisher;
}

export function openPublish(template: Template): void {
  current = template;
  emit();
}

function useCurrent(): Template | null {
  return useSyncExternalStore(
    (cb) => (listeners.add(cb), () => listeners.delete(cb)),
    () => current,
  );
}

export function PublishHost() {
  const t = useCurrent();
  if (!t) return null;
  return (
    <PublishDialog
      key={t.id}
      template={t}
      onClose={() => {
        current = null;
        emit();
      }}
    />
  );
}

// ------------------------------------------------------------------ dialog

const WRITE = new Set(['ADMIN', 'MAINTAIN', 'WRITE']);
type Phase = { kind: 'checking' } | { kind: 'setup'; status: PublishStatus | null; error?: string } | { kind: 'form'; status: PublishStatus } | { kind: 'sending'; status: PublishStatus } | { kind: 'done'; result: PublishResult; status: PublishStatus };

export function PublishDialog({ template, onClose, publisher = getPlatform().publisher }: { template: Template; onClose: () => void; publisher?: TemplatePublisher | undefined }) {
  const { sources } = useTemplateSources();
  const repos = useMemo(() => [...new Set(sources.map((x) => githubRepoOf(x.url)).filter((r): r is string => !!r))], [sources]);
  const [repo, setRepo] = useState<string | null>(repos[0] ?? null);
  const [phase, setPhase] = useState<Phase>({ kind: 'checking' });

  const check = (target = repo) => {
    if (!publisher) return setPhase({ kind: 'setup', status: null, error: 'Publishing needs the PrintR desktop app.' });
    if (!target) return;
    setPhase({ kind: 'checking' });
    publisher.status(target).then(
      (st) => setPhase(st.git && st.gh && st.login ? { kind: 'form', status: st } : { kind: 'setup', status: st }),
      (e) => setPhase({ kind: 'setup', status: null, error: describePublishError(e) }),
    );
  };
  useEffect(() => check(), []); // eslint-disable-line react-hooks/exhaustive-deps

  const title = phase.kind === 'done' ? (phase.result.unchanged ? 'Already up to date' : 'Sent') : 'Publish to registry';
  const pickRepo = (r: string) => {
    setRepo(r);
    check(r);
  };
  return (
    <Dialog open onOpenChange={(o) => !o && phase.kind !== 'sending' && onClose()} title={title} width={720} description={phase.kind === 'done' || !repo ? undefined : 'Add this label to one of your template registries.'}>
      {!repo ? (
        <NoRegistry onClose={onClose} />
      ) : (
        <>
          {repos.length > 1 && phase.kind !== 'done' && (
            <Field label="Registry">
              {(id) => <Select id={id} value={repo} disabled={phase.kind === 'sending'} onChange={(e) => pickRepo(e.target.value)} options={repos.map((r) => ({ value: r, label: r }))} />}
            </Field>
          )}
          {phase.kind === 'checking' && <p className={s.muted}>Checking your GitHub sign-in…</p>}
          {phase.kind === 'setup' && <Setup status={phase.status} error={phase.error} onRetry={() => check()} onClose={onClose} />}
          {(phase.kind === 'form' || phase.kind === 'sending') && (
            <PublishFormView
              key={repo}
              mine={isMyRepo(repo)}
              template={template}
              status={phase.status}
              sending={phase.kind === 'sending'}
              onCancel={onClose}
              onSend={async (req) => {
                if (!publisher) return;
                setPhase({ kind: 'sending', status: phase.status });
                try {
                  const result = await publisher.publish({ ...req, repo });
                  setPhase({ kind: 'done', result, status: phase.status });
                } catch (e) {
                  toast.error(describePublishError(e));
                  setPhase({ kind: 'form', status: phase.status });
                }
              }}
            />
          )}
          {phase.kind === 'done' && <Done result={phase.result} repo={repo} onClose={onClose} />}
        </>
      )}
    </Dialog>
  );
}

/** No GitHub registry added yet: say where publishing goes and how to add one. Sends nothing. */
function NoRegistry({ onClose }: { onClose: () => void }) {
  return (
    <div className={s.stack}>
      <p>Labels are published to a template registry of your own: a GitHub repo you’ve added as a template source.</p>
      <p className={s.muted}>Add one in Settings › Template sources (for example github.com/you/labels), then publish again.</p>
      <div className={s.footer}>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button
          variant="primary"
          onClick={() => {
            onClose();
            location.hash = routes.settings;
          }}
        >
          Open Settings
        </Button>
      </div>
    </div>
  );
}

function Setup({ status, error, onRetry, onClose }: { status: PublishStatus | null; error?: string | undefined; onRetry: () => void; onClose: () => void }) {
  const steps: { done: boolean; text: string; cmd?: string }[] = status
    ? [
        { done: status.git, text: 'Install Git', cmd: 'winget install Git.Git' },
        { done: status.gh, text: 'Install the GitHub CLI', cmd: 'winget install GitHub.cli' },
        { done: !!status.login, text: 'Sign in to GitHub', cmd: 'gh auth login' },
      ]
    : [];
  return (
    <div className={s.stack}>
      <p>PrintR publishes with your own GitHub account, through the GitHub CLI. Nothing is sent until you press Publish.</p>
      {error && (
        <p className={s.error} role="alert">
          <AlertTriangle size={16} aria-hidden /> {error}
        </p>
      )}
      {steps.length > 0 && (
        <ol className={s.steps}>
          {steps.map((st) => (
            <li key={st.text} className={st.done ? s.stepDone : undefined}>
              {st.done ? <CheckCircle2 size={16} aria-label="Done" /> : <span className={s.stepDot} aria-hidden />}
              <span>{st.text}</span>
              {!st.done && st.cmd && (
                <button type="button" className={s.cmd} onClick={() => navigator.clipboard?.writeText(st.cmd!).then(() => toast('Copied'))} aria-label={`Copy command ${st.cmd}`}>
                  <code>{st.cmd}</code>
                </button>
              )}
            </li>
          ))}
        </ol>
      )}
      <div className={s.footer}>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="primary" icon={<RefreshCw size={16} />} onClick={onRetry}>
          Check again
        </Button>
      </div>
    </div>
  );
}

function PublishFormView({ template, mine, status, sending, onCancel, onSend }: { template: Template; mine: boolean; status: PublishStatus; sending: boolean; onCancel: () => void; onSend: (req: ReturnType<typeof buildRequest>) => void }) {
  const lib = useRegistryLibrary();
  const categories = useMemo(() => {
    const list = lib?.categories?.length ? lib.categories : catalog.categories;
    return list.map((c) => ({ id: c.id, name: ('name' in c && c.name) || c.id }));
  }, [lib]);
  const [form, setForm] = useState<PublishForm>(() => initialForm(template, status.login ?? '', categories));
  const set = (p: Partial<PublishForm>) => setForm((f) => ({ ...f, ...p }));
  const [slugTouched, setSlugTouched] = useState(false);
  const canPush = WRITE.has(status.permission ?? '');
  const [mode, setMode] = useState<'pr' | 'push'>(mine && canPush ? 'push' : 'pr');

  const existing = lib?.getTemplate(`${form.category}/${form.slug}`);
  const draft = useMemo(() => buildDraft(template, form, existing, { keepValues: mine }), [template, form, existing, mine]);
  const preview = draft.value ?? template;
  const dims = labelDims(preview.media);
  const thumb = useThumbnail(preview, undefined, { scale: 2 });
  const errors = draft.issues.filter((i) => i.severity === 'error');
  const warnings = draft.issues.filter((i) => i.severity !== 'error');
  const stripped = !!template.samples?.length || (!!draft.value && JSON.stringify(draft.value.fields ?? []) !== JSON.stringify(template.fields ?? []));

  return (
    <div className={s.layout}>
      <div className={s.previewCol} ref={thumb.ref}>
        <LabelThumb widthDots={dims.width} heightDots={dims.height} src={thumb.label?.canvas ?? null} alt={`Preview of ${form.name}`} />
        <p className={s.caption}>{mine ? 'Your registry keeps your filled-in values and defaults.' : `Shown with example text. The registry gets the design with empty fields${stripped ? '; your filled-in values are removed' : ''}.`}</p>
      </div>
      <div className={s.stack}>
        <Field label="Name">{(id) => <TextField id={id} value={form.name} onChange={(e) => set({ name: e.target.value, ...(slugTouched ? {} : { slug: slugify(e.target.value) }) })} />}</Field>
        <div className={s.pair}>
          <Field label="Category">{(id) => <Select id={id} value={form.category} onChange={(e) => set({ category: e.target.value })} options={categories.map((c) => ({ value: c.id, label: c.name }))} />}</Field>
          <Field label="File name" hint={<code className={s.path}>{draft.path}</code>}>
            {(id) => (
              <TextField
                id={id}
                value={form.slug}
                invalid={!/^[a-z0-9][a-z0-9-]*$/.test(form.slug)}
                onChange={(e) => {
                  setSlugTouched(true);
                  set({ slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-') });
                }}
              />
            )}
          </Field>
        </div>
        <Field label="Description" hint="One line on what it's for.">{(id) => <TextArea id={id} rows={2} value={form.description} onChange={(e) => set({ description: e.target.value })} />}</Field>
        <Field label="Tags" hint="Comma separated, helps search.">
          {(id) => <TextField id={id} value={form.tags.join(', ')} onChange={(e) => set({ tags: e.target.value.split(',').map((t) => t.trim()).filter(Boolean) })} />}
        </Field>

        <div className={s.meta}>
          <span>
            By <strong>{form.author || '—'}</strong>
          </span>
          <span aria-hidden>·</span>
          <span>CC0 (anyone may reuse it)</span>
          <span aria-hidden>·</span>
          {draft.isUpdate ? <Badge tone="accent">Update to v{draft.version}</Badge> : <Badge>New</Badge>}
        </div>

        {(errors.length > 0 || warnings.length > 0) && (
          <ul className={s.issues} aria-label="Problems">
            {errors.map((i, n) => (
              <li key={`e${n}`} className={s.issueError}>
                <AlertTriangle size={14} aria-hidden /> <strong>{issueWhere(i.path, template)}:</strong> {i.message}
              </li>
            ))}
            {warnings.map((i, n) => (
              <li key={`w${n}`} className={s.issueWarn}>
                <AlertTriangle size={14} aria-hidden /> <strong>{issueWhere(i.path, template)}:</strong> {i.message}
              </li>
            ))}
          </ul>
        )}

        {canPush && (
          <Segmented
            aria-label="How to publish"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'pr', label: 'Pull request' },
              { value: 'push', label: 'Push to main' },
            ]}
          />
        )}
        <p className={s.muted}>{mode === 'pr' ? `Opens a pull request on ${status.repo}${canPush ? '' : ' from your fork'}. It syncs once it's merged.` : `Commits straight to ${status.repo}. It arrives on the next sync.`}</p>

        <div className={s.footer}>
          <Button variant="ghost" onClick={onCancel} disabled={sending}>
            Cancel
          </Button>
          <Button variant="primary" icon={mode === 'pr' ? <GitPullRequest size={16} /> : <UploadCloud size={16} />} disabled={!draft.ok} loading={sending} onClick={() => onSend(buildRequest(draft, mode))}>
            {mode === 'pr' ? 'Open pull request' : 'Publish'}
          </Button>
        </div>
      </div>
    </div>
  );
}


function Done({ result, repo, onClose }: { result: PublishResult; repo: string; onClose: () => void }) {
  const open = () => result.url && getPlatform().app.openExternal(result.url);
  return (
    <div className={s.stack}>
      <p className={s.success}>
        <CheckCircle2 size={20} aria-hidden />
        {result.unchanged ? `${repo} already has exactly this label. Nothing was sent.` : result.mode === 'pr' ? `Pull request opened on ${repo}. The label syncs once it’s merged.` : `Published to ${repo}. It arrives on the next sync.`}
      </p>
      {!result.unchanged && <p className={s.muted}>Commit {result.commit.slice(0, 7)} on {result.branch}</p>}
      <div className={s.footer}>
        {result.url && (
          <Button icon={<ExternalLink size={16} />} onClick={open}>
            View on GitHub
          </Button>
        )}
        <Button variant="primary" onClick={onClose}>
          Done
        </Button>
      </div>
    </div>
  );
}
