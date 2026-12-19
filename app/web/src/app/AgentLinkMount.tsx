/**
 * Wires the Agent link (p1-agent, src/agent) to the real app: library store, open designer, hash router, printer.
 * Mounted once in App on desktop. Owns the print-confirm sheet and publishes the connection to AgentStatus, the
 * "Agent connected" item in the top bars.
 */
import { Printer as PrinterIcon } from 'lucide-react';
import { getSources } from '@/app/registry/sources';
import { useEffect, useMemo, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { stickRisk, type Bitmap1, type FieldValue, type Template } from '@p1l/core';
import { startAgentLink, useAgentLinkState, type AgentHost } from '@/agent';
import type { PrintJob } from '@/agent/host';
import type { Screen } from '@/agent/protocol';
import { createAgentHost, type AgentHostDeps } from '@/app/agent-host';
import { setAgentPeer } from '@/app/agent-status';
import { getOpenDesigner, onOpenDesignerChange } from '@/app/open-designer';
import { routes } from '@/app/routes';
import { getSettings } from '@/app/settings';
import { catalog } from '@/library/catalog';
import { labelStore, presetStore, printHistory } from '@/library/store/instance';
import { newLabelId } from '@/library/store';
import { getPlatform } from '@/platform';
import { printerStore } from '@/printer';
import { labelDims, renderLabel } from '@/render';
import { Button, Checkbox, Dialog, LabelThumb, StickBands, StickHint, toast, type StickBand } from '@/ui';
import s from './AgentLinkMount.module.css';

const INSTANCE_KEY = 'printr.instanceId';

function instanceId(): string {
  let id = localStorage.getItem(INSTANCE_KEY);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(INSTANCE_KEY, id);
  }
  return id;
}

/** Hash route → agent screen + id. */
function currentRoute(): { screen: Screen; id: string | null } {
  const path = location.hash.replace(/^#/, '') || '/';
  const m = /^\/(print|edit)\/(.+)$/.exec(path);
  if (m) return { screen: m[1] as 'print' | 'edit', id: decodeURIComponent(m[2]!) };
  if (path === routes.newLabel) return { screen: 'new', id: null };
  if (path === routes.settings) return { screen: 'settings', id: null };
  return { screen: 'home', id: null };
}

function go(screen: Screen, id?: string) {
  const path =
    screen === 'edit' && id ? routes.edit(id)
    : screen === 'print' && id ? routes.print(id)
    : screen === 'new' ? routes.newLabel
    : screen === 'settings' ? routes.settings
    : routes.home;
  location.hash = `#${path}`;
}

// ---- confirm sheet queue (one at a time) ----
type Pending = { job: PrintJob; resolve: (a: { ok: boolean; allowSession: boolean }) => void };
let pending: Pending | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
function confirmPrint(job: PrintJob) {
  return new Promise<{ ok: boolean; allowSession: boolean }>((resolve) => {
    pending?.resolve({ ok: false, allowSession: false }); // a newer request replaces an unanswered one
    pending = { job, resolve };
    emit();
  });
}

async function renderCopies(template: Template, values: Readonly<Record<string, FieldValue>>, copies: number) {
  const out: Bitmap1[] = [];
  for (let i = 0; i < copies; i++) {
    const r = await renderLabel(template, { ...values }, { mode: 'print', copyIndex: i, copies });
    out.push(r.bitmap);
  }
  return out;
}

function createAppAgentHost(): AgentHost {
  const platform = getPlatform();
  const deps: AgentHostDeps = {
    app: { kind: platform.kind === 'android' ? 'android' : 'desktop', name: 'PrintR', version: platform.app.version, instanceId: instanceId() },
    labels: {
      snapshot: () => labelStore.snapshot(),
      getLabel: (id) => labelStore.getLabel(id),
      putLabel: (doc) => labelStore.putLabel(doc),
      newId: () => newLabelId(),
      subscribe: (cb) => labelStore.subscribe(() => cb()),
    },
    bundled: () => catalog.templates,
    designer: { get: getOpenDesigner, onChange: onOpenDesignerChange },
    router: {
      current: currentRoute,
      go,
      onChange: (cb) => {
        addEventListener('hashchange', cb);
        return () => removeEventListener('hashchange', cb);
      },
    },
    printer: {
      info: () => {
        const p = printerStore.getSnapshot();
        // 'ready' = known printer whose link is asleep; the next print reconnects by itself
        const connected = p.state === 'connected' || p.state === 'ready' || p.state === 'printing';
        return {
          connected,
          ...(connected ? { link: p.state === 'ready' ? ('asleep' as const) : ('awake' as const) } : {}),
          busy: p.state === 'printing',
          ...(p.device?.name ? { name: p.device.name } : {}),
          ...(p.battery !== null ? { battery: p.battery } : {}),
        };
      },
      print: async (bitmaps, template, job) => {
        const media = labelDims(template.media, rollSizes()).info;
        const status = await printerStore.print(bitmaps, { media }).done;
        if (status === 'done' && job) {
          const fromLibrary = !!labelStore.resolveTemplate(template.id);
          void printHistory.record({
            ...(fromLibrary ? { labelId: template.id } : {}),
            name: job.title || template.name,
            template,
            values: { ...job.values },
            copies: bitmaps.length,
            via: 'agent',
          });
        }
        return status === 'done' ? 'done' : status === 'cancelled' ? 'cancelled' : 'failed';
      },
      onChange: (cb) => printerStore.subscribe(cb),
    },
    registries: () => getSources().map((x) => ({ id: x.id, url: x.url, name: x.name, enabled: x.enabled, ...(x.mine ? { mine: true } : {}) })),
    render: renderCopies,
    confirmPrint,
    presets: presetStore,
    notifyOverwrite: (name, restore) =>
      toast(`Agent updated “${name}”`, { action: { label: 'Undo', onClick: restore } }),
  };
  return createAgentHost(deps);
}

/** App-defined rolls as core media sizes, so custom sizes resolve when printing. */
function rollSizes() {
  return Object.fromEntries(
    getSettings().rolls.map((r) => [r.id, { ...labelDims({ widthMm: r.widthMm, lengthMm: r.lengthMm }).info, key: r.id, label: r.name }]),
  );
}

export function AgentLinkMount() {
  const host = useMemo(createAppAgentHost, []);
  useEffect(() => startAgentLink(host), [host]);
  return (
    <>
      <AgentPeerBridge />
      <PrintConfirmSheet />
    </>
  );
}

/** Publishes the connected agent to the chrome's AgentStatus (top bars), which lives outside this lazy module. */
function AgentPeerBridge() {
  const st = useAgentLinkState();
  const name = st.phase === 'connected' ? (st.peer?.name ?? 'Agent') : null;
  useEffect(() => {
    setAgentPeer(name ? { name } : null);
    return () => setAgentPeer(null);
  }, [name]);
  return null;
}

/** First copy of the job, as it will print, for the confirm sheet (plus core's "may stick" bands). */
function usePreview(job: PrintJob | undefined) {
  const [p, setP] = useState<{ canvas: HTMLCanvasElement; width: number; height: number; bands: readonly StickBand[] } | null>(null);
  useEffect(() => {
    setP(null);
    if (!job) return;
    let live = true;
    renderLabel(job.template, { ...job.values }, { mode: 'print', copyIndex: 0, copies: job.copies })
      .then((r) => live && setP({ canvas: r.canvas, width: r.bitmap.width, height: r.bitmap.height, bands: stickRisk(r.bitmap).bands }))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [job]);
  return p;
}

function PrintConfirmSheet() {
  const current = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => pending,
  );
  const [allow, setAllow] = useState(false);
  useEffect(() => setAllow(false), [current]);
  const preview = usePreview(current?.job);
  const answer = (ok: boolean) => {
    if (!current) return;
    current.resolve({ ok, allowSession: ok && allow });
    pending = null;
    emit();
  };
  const job = current?.job;
  return (
    <Dialog
      open={!!job}
      onOpenChange={(o) => !o && answer(false)}
      title="Print for the agent?"
      description={job ? `The agent wants to print ${job.copies} × “${job.title}”.` : undefined}
      width={420}
      footer={
        <>
          <Button onClick={() => answer(false)}>Don’t print</Button>
          <Button variant="primary" icon={<PrinterIcon />} onClick={() => answer(true)}>
            Print {job?.copies ?? 1}
          </Button>
        </>
      }
    >
      {preview && (
        <div className={s.preview}>
          <div className={s.previewLabel} style={{ aspectRatio: `${preview.width} / ${preview.height}`, '--ar': preview.width / preview.height } as CSSProperties}>
            <LabelThumb widthDots={preview.width} heightDots={preview.height} src={preview.canvas} alt={job?.title ?? 'Label'} />
            <StickBands bands={preview.bands} heightDots={preview.height} />
          </div>
          <StickHint bands={preview.bands} />
        </div>
      )}
      <Checkbox checked={allow} onChange={setAllow} label="Allow agent printing until I close PrintR" />
    </Dialog>
  );
}
