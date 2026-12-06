// Tauri dry-run harness: real core Printer over TauriBleTransport (Rust btleplug layer), job = print-test "P1L OK".
import { createBitmap1, setDot } from '../../../app/core/src/bitmap.ts';
import { encodeJob, HEAD_DOTS } from '../../../app/core/src/encode/encode.ts';
import { Printer } from '../../../app/core/src/printer/printer.ts';
import { TracingTransport } from '../../../app/core/src/transport/tracing.ts';
import { TauriBleTransport, type TauriApi } from '../../../app/web/src/platform/ble-tauri.ts';
import job from '../../../app/core/test/printer/fixtures/job-p1lok.json';
import jobEditor from '../../../app/core/test/printer/fixtures/job-editor-sample.json';
import jobPickup from '../../../app/core/test/printer/fixtures/job-pickup-days.json';
import jobDense from '../../../app/core/test/printer/fixtures/job-dense-stress.json';
import { planJob } from '../../../app/core/src/printer/pacing.ts';
const FIXTURES: Record<string, { packets: string[] }> = { p1lok: job, 'editor-sample': jobEditor, 'pickup-days': jobPickup, 'dense-stress': jobDense };

const HEIGHT = 240;
const T = (window as any).__TAURI_INTERNALS__;
const api: TauriApi = {
  invoke: (cmd, args) => T.invoke(cmd, args ?? {}),
  async listen(event, cb) {
    const handler = T.transformCallback((e: { payload: unknown }) => cb(e.payload as never));
    const eventId = await T.invoke('plugin:event|listen', { event, target: { kind: 'Any' }, handler });
    return () => void T.invoke('plugin:event|unlisten', { event, eventId });
  },
};

function bitmap() {
  const canvas = document.createElement('canvas');
  canvas.width = HEAD_DOTS; canvas.height = HEIGHT;
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, HEAD_DOTS, HEIGHT);
  g.fillStyle = '#000'; g.strokeStyle = '#000';
  g.lineWidth = 2; g.strokeRect(9, 9, HEAD_DOTS - 18, HEIGHT - 18);
  g.font = '700 36px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('P1L OK', HEAD_DOTS / 2, HEIGHT / 2);
  const px = g.getImageData(0, 0, HEAD_DOTS, HEIGHT).data;
  const bm = createBitmap1(HEAD_DOTS, HEIGHT);
  for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < HEAD_DOTS; x++) {
    const i = (y * HEAD_DOTS + x) * 4;
    if (0.299 * px[i]! + 0.587 * px[i + 1]! + 0.114 * px[i + 2]! < 128) setDot(bm, x, y, true);
  }
  return bm;
}
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

(window as any).p1lTauriHarness = async (opts: { mode: 'printer' | 'rust'; releaseAfterMs?: number; deviceId?: string; jsPaced?: boolean; fixture?: string; schedule?: 'plan' | 'default' }) => {
  const log: string[] = [];
  const bm = bitmap();
  const packets = encodeJob(bm);
  const same = packets.length === job.packets.length && packets.every((p, i) => hex(p) === job.packets[i]);
  log.push('job bytes match job-p1lok.json: ' + same + ' (' + packets.map((p) => p.length).join('+') + ')');
  const device = { id: opts.deviceId ?? 'dr:y0:00:00:00:01', name: 'P1L' };
  const tr = new TauriBleTransport(api, device);
  await api.invoke('ble_trace', { reset: true });
  if (opts.mode === 'rust') {
    await tr.connect();
    log.push('connected maxChunk ' + tr.maxChunk);
    const fx = FIXTURES[opts.fixture ?? 'p1lok']!;
    log.push('fixture ' + (opts.fixture ?? 'p1lok') + ': ' + fx.packets.map((h) => h.length / 2).join('+') + ' B');
    const jp = fx.packets.map((h: string) => Uint8Array.from(h.match(/../g)!.map((x) => parseInt(x, 16))));
    // 'plan' (default): core's planJob schedule, exactly what Printer passes; 'default': the transport's own cadence.
    const at = opts.schedule === 'default' ? Array.from({ length: jp.reduce((n, p) => n + Math.ceil(p.length / 245), 0) }, (_, i) => i * tr.jobPeriodMs) : planJob(jp, 245).map((c) => c.at);
    log.push('schedule ' + (opts.schedule ?? 'plan') + ': last chunk at ' + at.at(-1)!.toFixed(1) + ' ms');
    await tr.writeJob(jp, { maxChunk: 245, gapMs: 12, ...(opts.schedule === 'default' ? {} : { at }), disconnectAfterMs: opts.releaseAfterMs ?? 2500 });
    await new Promise((r) => setTimeout(r, 300));
    const events = await tr.trace();
    return { log, rustEvents: events, maxChunk: 245, packets: fx.packets, at };
  }
  // jsPaced: hide writeJob so core paces chunks from JS timers (the pre-959ae22 path), for old-vs-new comparisons.
  const inner = opts.jsPaced
    ? (new Proxy(tr, {
        get: (o, k) => (k === 'writeJob' ? undefined : typeof (o as any)[k] === 'function' ? (o as any)[k].bind(o) : Reflect.get(o, k, o)),
      }) as TauriBleTransport)
    : tr;
  log.push('path: ' + (opts.jsPaced ? 'JS-paced chunks' : 'native writeJob') + ', visibility ' + document.visibilityState);
  const tracer = new TracingTransport(inner);
  const printer = new Printer(tracer, { releaseAfterMs: opts.releaseAfterMs ?? 2500, nativeJobs: true });
  await printer.connect();
  log.push('connected maxChunk ' + tr.maxChunk);
  tracer.reset?.();
  const t0 = performance.now();
  await printer.print(bm);
  log.push('print resolved after ' + Math.round(performance.now() - t0) + ' ms, visibility ' + document.visibilityState);
  await new Promise((r) => setTimeout(r, (opts.releaseAfterMs ?? 2500) + 800));
  log.push('connected after release wait: ' + tr.connected);
  return { log, trace: tracer.trace('tauri-printer'), rustEvents: await tr.trace() };
};
