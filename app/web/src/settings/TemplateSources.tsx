/**
 * Settings › Template sources: registries the user adds (p1l-registry/1). There is no built-in one; a new install
 * starts empty.
 * Each source: enable switch, status + last sync, Sync now, and a menu (move up/down, copy address, remove).
 * Order matters: earlier sources win when two share a template id.
 */
import { ArrowDown, ArrowUp, Copy, Library, MoreHorizontal, Plus, RefreshCw, Trash2, UserCheck, UserX } from 'lucide-react';
import { useEffect, useState } from 'react';
import { syncNow } from '@/app/registry/service';
import { getSourceState } from '@/app/registry/sources';
import {
  addSource, moveSource, normaliseSourceUrl, sourceNameFromUrl, removeSource, setSourceEnabled, setSourceMine, useTemplateSources, type SourceState, type TemplateSource,
} from '@/app/registry/sources';
import { Badge, Button, Dialog, Field, IconButton, Menu, Switch, TextField, toast } from '@/ui';
import { cx } from '@/ui/cx';
import { Group, Row } from './rows';
import s from './Settings.module.css';

/** Sync every enabled source, then say what happened (an unchanged sync would otherwise look like nothing). */
async function syncAll(sources: TemplateSource[]) {
  await syncNow();
  const states = sources.filter((x) => x.enabled).map((x) => getSourceState(x.id));
  const failed = states.filter((x) => x.status === 'error' || x.status === 'offline').length;
  const updated = states.filter((x) => x.status === 'updated').length;
  if (failed) toast(failed === states.length ? 'Couldn’t reach your template sources. Using saved copies.' : `${failed} source${failed > 1 ? 's' : ''} couldn’t sync. Using saved copies.`);
  else toast(updated ? 'Templates updated' : 'Templates are up to date');
}

export function TemplateSources() {
  const { sources, state } = useTemplateSources();
  const [adding, setAdding] = useState(false);
  const anySyncing = sources.some((src) => state[src.id]?.status === 'syncing');
  const now = useNow(30_000);

  return (
    <Group icon={<Library />} title="Template sources">
      <Row
        title="Shared templates"
        hint={sources.length ? 'Labels from template registries you’ve added. They update by themselves and stay available offline.' : 'Add a registry URL or GitHub repo to get its templates. They update by themselves and stay available offline.'}
      >
        {sources.length > 0 && (
          <Button icon={<RefreshCw className={cx(anySyncing && s.spin)} />} disabled={anySyncing || !sources.some((x) => x.enabled)} onClick={() => void syncAll(sources)}>
            {anySyncing ? 'Syncing…' : 'Sync all'}
          </Button>
        )}
      </Row>
      {sources.map((src, i) => (
        <SourceRow key={src.id} src={src} st={state[src.id] ?? { status: 'never' }} first={i === 0} last={i === sources.length - 1} now={now} />
      ))}
      <div className={s.subRow}>
        <div className={s.rowText}>
          <div className={s.rowHint}>
            {sources.length ? 'Sources higher in the list win when two have the same template.' : 'No template sources yet. A source is a URL that serves index.json, or a GitHub repo like github.com/you/labels.'}
          </div>
        </div>
        <Button icon={<Plus />} onClick={() => setAdding(true)}>
          Add source
        </Button>
      </div>
      <AddSourceDialog open={adding} onOpenChange={setAdding} />
    </Group>
  );
}

function SourceRow({ src, st, first, last, now }: { src: TemplateSource; st: SourceState; first: boolean; last: boolean; now: number }) {
  const syncing = st.status === 'syncing';
  return (
    <div className={cx(s.subRow, s.source, !src.enabled && s.sourceOff)}>
      <Switch checked={src.enabled} onChange={(on) => setSourceEnabled(src.id, on)} aria-label={`Use ${src.name}`} />
      <div className={s.rowText}>
        <div className={s.rowTitle}>
          {src.name}
          {src.mine && <span className={s.muted}> · My registry</span>}
        </div>
        <div className={s.rowHint}>{src.enabled ? <StatusLine st={st} now={now} /> : 'Off: its templates are hidden.'}</div>
      </div>
      <IconButton
        label={syncing ? `Syncing ${src.name}` : `Sync ${src.name} now`}
        icon={<RefreshCw className={cx(syncing && s.spin)} />}
        disabled={!src.enabled || syncing}
        onClick={() => void syncNow(src.id)}
      />
      <Menu
        trigger={<IconButton label={`More for ${src.name}`} icon={<MoreHorizontal />} />}
        items={[
          { label: 'Move up', icon: <ArrowUp />, disabled: first, onSelect: () => moveSource(src.id, -1) },
          { label: 'Move down', icon: <ArrowDown />, disabled: last, onSelect: () => moveSource(src.id, 1) },
          {
            label: 'Copy address',
            icon: <Copy />,
            onSelect: () =>
              void navigator.clipboard?.writeText(src.url).then(
                () => toast('Address copied'),
                () => toast.error('Couldn’t copy'),
              ),
          },
          src.mine
            ? { label: 'Not my registry', icon: <UserX />, onSelect: () => setSourceMine(src.id, false) }
            : {
                label: 'This is my registry',
                icon: <UserCheck />,
                onSelect: () => {
                  setSourceMine(src.id, true);
                  toast(`${src.name}: publishing keeps your values and can go straight to main`);
                },
              },
          'separator' as const,
          {
            label: 'Remove source',
            icon: <Trash2 />,
            danger: true,
            onSelect: () => {
              removeSource(src.id);
              toast(`Removed ${src.name}`);
            },
          },
        ]}
      />
    </div>
  );
}

function StatusLine({ st, now }: { st: SourceState; now: number }) {
  const when = st.lastSyncedAt ? ago(st.lastSyncedAt, now) : null;
  const count = st.templates !== undefined ? `${st.templates} template${st.templates === 1 ? '' : 's'}` : null;
  const rejected = st.rejected ? (
    <Badge tone="warning">
      {st.rejected} skipped
    </Badge>
  ) : null;
  switch (st.status) {
    case 'syncing':
      return <>Checking for updates…</>;
    case 'updated':
    case 'unchanged':
      return (
        <span className={s.statusLine}>
          {[count, when && `synced ${when}`].filter(Boolean).join(' · ')}
          {rejected}
        </span>
      );
    case 'offline':
      return (
        <span className={s.statusLine}>
          <Badge>Offline</Badge>
          {when ? `Using the copy from ${when}` : 'Not downloaded yet'}
        </span>
      );
    case 'error':
      return (
        <span className={s.statusLine}>
          <Badge tone="danger">Couldn’t sync</Badge>
          {st.error ?? 'Try again later.'}
        </span>
      );
    default:
      return <>Not synced yet</>;
  }
}

function AddSourceDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [url, setUrl] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (open) {
      setUrl('');
      setName('');
      setError(null);
    }
  }, [open]);
  const submit = () => {
    try {
      const src = addSource(url, name);
      onOpenChange(false);
      toast.success(`Added ${src.name}`);
      void syncNow(src.id);
    } catch (e) {
      setError(e instanceof Error && e.message !== 'Invalid URL' ? e.message : 'That doesn’t look like a web address.');
    }
  };
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Add a template source"
      description="A GitHub repository or web address that hosts a PrintR template registry (index.json)."
      width={460}
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="primary" disabled={!url.trim()} onClick={submit}>
            Add and sync
          </Button>
        </>
      }
    >
      <form
        className={s.rollForm}
        onSubmit={(e) => {
          e.preventDefault();
          if (url.trim()) submit();
        }}
      >
        <Field label="Address" error={error ?? undefined} hint="github.com/owner/repo is fine: PrintR reads its main branch.">
          {(id) => (
            <TextField
              id={id}
              value={url}
              invalid={!!error}
              onChange={(e) => {
                setUrl(e.target.value);
                setError(null);
              }}
              placeholder="github.com/you/your-templates"
              inputMode="url"
              autoFocus
            />
          )}
        </Field>
        <Field label="Name (optional)" hint="Shown on its templates in the library.">
          {(id) => <TextField id={id} value={name} onChange={(e) => setName(e.target.value)} placeholder={url ? sourceNameFromUrlSafe(url) : 'Team labels'} />}
        </Field>
      </form>
    </Dialog>
  );
}

function useNow(ms: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

function ago(t: number, now: number): string {
  const m = Math.round((now - t) / 60_000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? 'yesterday' : `${d} days ago`;
}

function sourceNameFromUrlSafe(input: string): string {
  try {
    return sourceNameFromUrl(normaliseSourceUrl(input));
  } catch {
    return 'Team labels';
  }
}
