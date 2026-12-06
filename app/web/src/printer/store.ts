/**
 * Printer state: one store over `getPlatform().printers` (or the dev mock) plus core's `Printer`.
 * `printerStore` is the non-hook singleton (agent bridge); `usePrinter()` wraps it for React.
 * Nothing runs until first use: the store is built on the first `getSnapshot()`, `subscribe()` or action.
 *
 * The link is lazy: a known printer shows 'ready' without connecting, and a print connects. An idle link is released
 * after `settings.keepConnectedMin` minutes (back to 'ready'; null = keep it). A printer that doesn't answer is
 * 'offline', not an error.
 */
import {
  HEAD_WIDTH_DOTS,
  P1L_BLE,
  Printer,
  PrinterError,
  toHeadBitmap,
  type Bitmap1,
  type PrinterApi,
  type PrintProgress,
  type Transport,
} from '@p1l/core';
import { useMemo, useSyncExternalStore } from 'react';
import { getSettings, subscribeSettings, type Settings } from '@/app/settings';
import { getPlatform } from '@/platform';
import type {
  AppPlatform,
  BluetoothAvailability,
  HapticsPlatform,
  PrinterDevice,
  PrinterPlatform,
  ScanHandle,
} from '@/platform/types';
import { readBattery } from './battery';
import { describeAvailability, describeError } from './errors';
import { createMockPrinters, mockPrinterRequest, onMockPrinterChange } from './mock';
import type {
  ErrorAction,
  HumanError,
  JobStatus,
  PrinterActions,
  PrinterSnapshot,
  PrinterState,
  PrintHandle,
  PrintJob,
  PrintRequestOptions,
  UsePrinter,
} from './types';

export const SCAN_TIMEOUT_MS = 15000;
/** localStorage key of the last connected printer (`{ id, name }`), preferred when picking a known printer. */
export const LAST_DEVICE_KEY = 'p1l.printer.last';
/** `availability()` is only a hint: Chrome's can hang for minutes. After this long, assume Bluetooth is there. */
export const AVAILABILITY_TIMEOUT_MS = 3000;
/**
 * Busy, then this much status silence = idle. The real P1L stops reporting without a final idle frame; core's
 * Printer uses the same default (`statusSilenceMs`).
 */
const BUSY_SILENCE_MS = 1500;
/** While a job waits for an offline printer, try to reach it this often. */
export const OFFLINE_RETRY_MS = 5000;
/** Share of a label's progress bar spent sending bytes; the rest is the printer printing. */
const SEND_SHARE = 0.85;
/** Connect failures that just mean "switched off or out of range": shown as 'offline', not as an error. */
const OFFLINE_CODES: ReadonlySet<string> = new Set(['device-not-found', 'connect-failed', 'timeout']);

type KeyValue = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
type PrinterSettings = Pick<Settings, 'printOffset' | 'keepConnectedMin'>;

export interface PrinterStoreDeps {
  printers: PrinterPlatform;
  /** Default: core's `Printer` (the store releases idle links itself, so no `releaseAfterMs`). */
  makePrinter?: (transport: Transport) => PrinterApi;
  /** Remembers the last device. Null: don't persist. */
  storage?: KeyValue | null;
  haptics?: Pick<HapticsPlatform, 'notify'>;
  app?: Pick<AppPlatform, 'keepAwake'>;
  /** Default: the app settings. */
  settings?: () => PrinterSettings;
  /** Calls back when the settings may have changed; a new `keepConnectedMin` re-arms the idle release. Default: the app settings. */
  onSettingsChange?: (cb: () => void) => () => void;
  mock?: boolean;
}

export interface PrinterStore extends PrinterActions {
  getSnapshot(): PrinterSnapshot;
  subscribe(cb: () => void): () => void;
}

interface InternalStore extends PrinterStore {
  /** Stop scanning, cancel jobs, drop the link, unsubscribe. */
  dispose(): void;
}

/**
 * Diagnostic job record for the desktop job log. Set on transports that expose a `jobInfo` property
 * (TauriBleTransport); it is never sent to the printer.
 */
export interface JobInfo {
  readonly media: string | null;
  readonly widthMm: number | null;
  readonly lengthMm: number | null;
  readonly orientation: string | null;
  readonly offset: { readonly x: number; readonly y: number };
  readonly copies: number;
}

interface Job {
  readonly labels: readonly Bitmap1[];
  readonly info: JobInfo | undefined;
  readonly onProgress: ((job: PrintJob) => void) | undefined;
  readonly controller: AbortController;
  readonly resolve: (status: JobStatus) => void;
  view: PrintJob;
}

function labelProgress(p: PrintProgress): number {
  if (p.phase === 'done') return 1;
  if (p.phase === 'sending') return p.total > 0 ? (SEND_SHARE * p.sent) / p.total : 0;
  return p.phase === 'printing' ? SEND_SHARE : 0;
}

function upsertByRssi(list: readonly PrinterDevice[], d: PrinterDevice): PrinterDevice[] {
  return [d, ...list.filter((x) => x.id !== d.id)].sort(
    (a, b) => (b.rssi ?? Number.NEGATIVE_INFINITY) - (a.rssi ?? Number.NEGATIVE_INFINITY),
  );
}

function sameSnapshot(a: PrinterSnapshot, b: PrinterSnapshot): boolean {
  return (Object.keys(a) as (keyof PrinterSnapshot)[]).every((k) => Object.is(a[k], b[k]));
}

/** Builds a store. Tests use this directly; the app uses the lazy `printerStore` singleton. */
export function createPrinterStore(deps: PrinterStoreDeps): InternalStore {
  const { printers, storage = null, haptics, app, mock = false } = deps;
  const makePrinter = deps.makePrinter ?? ((t: Transport): PrinterApi => new Printer(t, { nativeJobs: true }));
  const settings = deps.settings ?? getSettings;
  const listeners = new Set<() => void>();

  let availability: BluetoothAvailability | null = null;
  let link: 'idle' | 'connecting' | 'connected' = 'idle';
  let scanHandle: ScanHandle | null = null;
  let failed = false;
  let lastError: HumanError | null = null;
  /** The printer we use: connected, connecting, or known and asleep ('ready' / 'offline'). */
  let device: PrinterDevice | null = null;
  /** The last attempt to reach `device` found it switched off or out of range. */
  let offline = false;
  let offlineRetry: ReturnType<typeof setTimeout> | undefined;
  let battery: number | null = null;
  /** The printer's last status said busy (feeding / printing). */
  let busy = false;
  let releaseAt: number | null = null;
  let releaseTimer: ReturnType<typeof setTimeout> | undefined;
  let busySilence: ReturnType<typeof setTimeout> | undefined;
  let found: PrinterDevice[] = [];
  let known: PrinterDevice[] = [];
  let printer: PrinterApi | null = null;
  /** Transport behind `printer`, for the diagnostic `jobInfo` hand-off. */
  let linkTransport: Transport | null = null;
  let unlink: (() => void) | null = null;
  let connecting: Promise<void> | null = null;
  /** Bumped whenever the link is replaced or dropped, so late callbacks from an old link are ignored. */
  let linkGen = 0;
  /** Off after an explicit disconnect, until the user connects or prints again. */
  let autoReconnect = true;
  const queue: Job[] = [];
  let running: Job | null = null;
  let lastJob: Job | null = null;
  /** The last failed job, re-queued (unprinted labels only) by the 'retry' action. */
  let retryable: Job | null = null;
  let nextJobId = 1;
  let disposed = false;

  function state(): PrinterState {
    if (availability !== null && availability !== 'ready') return availability;
    if (failed) return 'error';
    if (running) return 'printing';
    // Quiet retries while offline stay 'offline'; the dot doesn't blink every few seconds.
    if (link === 'connecting') return offline ? 'offline' : 'connecting';
    if (scanHandle) return 'scanning';
    if (link === 'connected') return 'connected';
    if (device) return offline ? 'offline' : 'ready';
    return 'disconnected';
  }

  function build(): PrinterSnapshot {
    return {
      state: state(),
      device,
      battery,
      lastError,
      found,
      known,
      job: (running ?? queue[0] ?? lastJob)?.view ?? null,
      releaseAt,
      mock,
    };
  }

  let snapshot = build();

  function emit(): void {
    const next = build();
    if (sameSnapshot(next, snapshot)) return;
    snapshot = next;
    for (const cb of [...listeners]) cb();
  }

  function fail(err: unknown): void {
    lastError = describeError(err);
    failed = true;
    emit();
  }

  /** Every user action starts by leaving the 'error' state. */
  function clearFailure(): void {
    failed = false;
    lastError = null;
  }

  // ------------------------------------------------------------ availability, known devices, last device

  /** No printer support here (plain browser): final. Nothing moves the store out of 'unsupported'. */
  function unsupported(): boolean {
    return availability === 'unsupported';
  }

  function setAvailability(a: BluetoothAvailability): void {
    if (disposed || unsupported()) return;
    availability = a;
    if (a === 'unsupported') {
      // Whatever was going on can't continue: fail waiting jobs, drop the link. `device`/`known` stay for display.
      clearOfflineRetry();
      if (scanHandle) stopScan();
      for (const job of queue.splice(0)) finish(job, 'failed', undefined, describeAvailability('unsupported'));
      running?.controller.abort();
      void disconnectQuietly(detach());
    }
    emit();
    if (a === 'ready') pump();
  }

  /**
   * A hint, never awaited by the UI: on timeout assume Bluetooth is there and let connect be the real test. A late
   * answer still counts (so a slow 'unsupported' wins over the assumption).
   */
  function loadAvailability(): void {
    let answered = false;
    const timer = setTimeout(() => {
      if (!answered && availability === null) setAvailability('ready');
    }, AVAILABILITY_TIMEOUT_MS);
    printers.availability().then(
      (a) => {
        answered = true;
        clearTimeout(timer);
        setAvailability(a);
      },
      (err: unknown) => {
        answered = true;
        clearTimeout(timer);
        if (availability === null) fail(err);
      },
    );
  }

  function lastDevice(): PrinterDevice | null {
    try {
      const raw: unknown = JSON.parse(storage?.getItem(LAST_DEVICE_KEY) ?? 'null');
      if (raw && typeof raw === 'object' && 'id' in raw && 'name' in raw) {
        const { id, name } = raw;
        if (typeof id === 'string' && typeof name === 'string') return { id, name };
      }
    } catch {
      // corrupt entry: treat as none
    }
    return null;
  }

  function rememberLast(d: PrinterDevice): void {
    try {
      storage?.setItem(LAST_DEVICE_KEY, JSON.stringify({ id: d.id, name: d.name }));
    } catch {
      // storage full or blocked: picking falls back to the first known printer
    }
  }

  /** The known P1L to use: the last-used one if it is still known, else the first. */
  function pickKnown(): PrinterDevice | null {
    const lastId = lastDevice()?.id;
    const p1l = known.filter((d) => d.name.startsWith(P1L_BLE.namePrefix));
    return p1l.find((d) => d.id === lastId) ?? p1l[0] ?? null;
  }

  async function refreshKnown(): Promise<void> {
    try {
      known = await printers.knownDevices();
    } catch {
      return; // keep the list we have; nothing here for the user to act on
    }
    if (disposed) return;
    if (!device && link === 'idle') device = pickKnown();
    emit();
    pump();
  }

  // ------------------------------------------------------------ discovery

  function scan(): void {
    clearFailure();
    if (scanHandle || !printers.scan) {
      emit();
      return;
    }
    found = [];
    let handle: ScanHandle | null = null;
    try {
      handle = printers.scan({
        timeoutMs: SCAN_TIMEOUT_MS,
        onFound: (d) => {
          if (handle && scanHandle !== handle) return;
          found = upsertByRssi(found, d);
          emit();
        },
      });
    } catch (err) {
      fail(err);
      return;
    }
    const current = handle;
    scanHandle = current;
    emit();
    current.done.then(
      () => {
        if (scanHandle !== current) return;
        scanHandle = null;
        emit();
      },
      (err: unknown) => {
        if (scanHandle !== current) return;
        scanHandle = null;
        fail(err);
      },
    );
  }

  function stopScan(): void {
    scanHandle?.stop();
    scanHandle = null;
    emit();
  }

  // ------------------------------------------------------------ link

  /** Forget the current link (late callbacks from it are ignored) and return its printer. `device` stays. */
  function detach(): PrinterApi | null {
    linkGen++;
    disarmRelease();
    setBusy(false);
    const old = printer;
    unlink?.();
    unlink = null;
    printer = null;
    linkTransport = null;
    battery = null;
    link = 'idle';
    return old;
  }

  async function disconnectQuietly(old: PrinterApi | null): Promise<void> {
    try {
      await old?.disconnect();
    } catch {
      // we're leaving this printer anyway
    }
  }

  // ------------------------------------------------------------ idle release

  function disarmRelease(): void {
    clearTimeout(releaseTimer);
    releaseTimer = undefined;
    releaseAt = null;
  }

  /**
   * (Re)start the idle countdown: connected, no job, printer not busy, and a limit set. Otherwise no countdown
   * (`releaseAt` null). Callers emit.
   */
  function armRelease(): void {
    disarmRelease();
    const minutes = settings().keepConnectedMin;
    if (link !== 'connected' || running || queue.length > 0 || busy || minutes === null || disposed) return;
    const ms = Math.max(0, minutes) * 60_000;
    releaseAt = Date.now() + ms;
    releaseTimer = setTimeout(() => {
      releaseTimer = undefined;
      if (busy || running) return; // whatever made it busy re-arms when it settles
      void release();
    }, ms);
  }

  /** Track the printer's busy flag; busy stops the countdown, idle again (or silence) starts a fresh one. */
  function setBusy(nowBusy: boolean): void {
    clearTimeout(busySilence);
    busySilence = undefined;
    if (nowBusy) {
      busySilence = setTimeout(() => {
        busySilence = undefined;
        setBusy(false);
        armRelease();
        emit();
      }, BUSY_SILENCE_MS);
    }
    busy = nowBusy;
  }

  /** Drop the link on purpose. The printer stays known ('ready'); the next print reconnects. */
  async function release(): Promise<void> {
    await disconnectQuietly(detach());
    emit();
  }

  /**
   * The link went down without us asking. The printer is still known ('ready') and the next print reconnects. A job
   * running at a drop fails on its own (Printer aborts it); queued jobs reconnect when it settles.
   */
  function onLinkDown(gen: number): void {
    if (gen !== linkGen) return;
    detach();
    emit();
    if (!running) pump();
  }

  function clearOfflineRetry(): void {
    clearTimeout(offlineRetry);
    offlineRetry = undefined;
  }

  /** Connect without clearing an error: also used by auto-reconnect. Never rejects; failures land in the state. */
  function connectTo(d: PrinterDevice): Promise<void> {
    if (unsupported()) {
      emit();
      return Promise.resolve();
    }
    if (connecting && link === 'connecting' && device?.id === d.id) return connecting;
    if (link === 'connected' && device?.id === d.id) {
      emit();
      return Promise.resolve();
    }
    if (scanHandle) stopScan();
    clearOfflineRetry();
    const old = detach();
    const gen = linkGen;
    device = d;
    link = 'connecting';
    emit();
    const attempt = (async () => {
      await disconnectQuietly(old);
      try {
        if (gen !== linkGen) return;
        const transport = await printers.openTransport(d);
        if (gen !== linkGen) return;
        const p = makePrinter(transport);
        const offStatus = p.onStatus((status) => {
          if (gen !== linkGen) return;
          const b = readBattery(transport);
          const nowBusy = status.busy === true;
          const changed = nowBusy !== busy;
          setBusy(nowBusy); // also restarts the silence timer on every busy frame
          if (changed) armRelease();
          if (b === battery && !changed) return;
          battery = b;
          emit();
        });
        const offDrop = transport.onDisconnect(() => onLinkDown(gen));
        unlink = () => {
          offStatus();
          offDrop();
        };
        printer = p;
        linkTransport = transport;
        await p.connect();
        if (gen !== linkGen) return;
        link = 'connected';
        offline = false;
        battery = readBattery(transport);
        rememberLast(d);
        armRelease();
        pump(); // before emitting, so a waiting job goes straight to 'printing' without a 'connected' blink
        emit();
        void refreshKnown();
      } catch (err) {
        if (gen !== linkGen) return;
        detach();
        if (OFFLINE_CODES.has(describeError(err).code)) goOffline();
        else fail(err);
      }
    })();
    connecting = attempt;
    void attempt.finally(() => {
      if (connecting === attempt) connecting = null;
    });
    return attempt;
  }

  /** Calm: no error. A waiting job keeps waiting, and we look for the printer again every few seconds. */
  function goOffline(): void {
    offline = true;
    emit();
    if (queue.length > 0 && !disposed) {
      offlineRetry = setTimeout(() => {
        offlineRetry = undefined;
        pump();
      }, OFFLINE_RETRY_MS);
    }
  }

  function connect(d: PrinterDevice): Promise<void> {
    clearFailure();
    autoReconnect = true;
    offline = false;
    return connectTo(d);
  }

  /** Settings "Disconnect now": stop the job, release the link, stay 'ready'. Waiting jobs wait for the next print. */
  async function disconnect(): Promise<void> {
    clearFailure();
    autoReconnect = false;
    clearOfflineRetry();
    if (scanHandle) stopScan();
    running?.controller.abort();
    await release();
  }

  function reconnect(): Promise<void> {
    clearFailure();
    const d = device ?? pickKnown();
    if (d) return connect(d);
    scan();
    return Promise.resolve();
  }

  async function forget(deviceId: string): Promise<void> {
    clearFailure();
    if (device?.id === deviceId) {
      clearOfflineRetry();
      offline = false;
      await disconnectQuietly(detach());
      device = null;
    }
    if (lastDevice()?.id === deviceId) storage?.removeItem(LAST_DEVICE_KEY);
    try {
      await printers.forget(deviceId);
    } catch (err) {
      fail(err);
    }
    known = known.filter((d) => d.id !== deviceId);
    emit();
    await refreshKnown();
  }

  async function requestPermission(): Promise<void> {
    clearFailure();
    emit();
    try {
      setAvailability(await printers.requestPermission());
    } catch (err) {
      fail(err);
    }
  }

  async function openSettings(): Promise<void> {
    clearFailure();
    emit();
    try {
      await printers.openSettings?.();
    } catch (err) {
      fail(err);
    }
  }

  // ------------------------------------------------------------ jobs

  function ensureConnection(): void {
    if (!autoReconnect || link !== 'idle' || offlineRetry !== undefined) return;
    if (availability !== null && availability !== 'ready') return;
    const d = device ?? pickKnown();
    if (d) void connectTo(d); // no printer yet: the job waits until the user connects one
  }

  function pump(): void {
    if (disposed || running) return;
    const next = queue[0];
    if (!next) return;
    if (link !== 'connected' || !printer) {
      ensureConnection();
      return;
    }
    queue.shift();
    disarmRelease();
    tagJob(next, linkTransport);
    void run(next, printer);
  }

  function update(job: Job, patch: Partial<PrintJob>): void {
    job.view = { ...job.view, ...patch };
    job.onProgress?.(job.view);
    emit();
  }

  /** `human` overrides the description of `err` (e.g. the unsupported text, which isn't an error object). */
  function finish(job: Job, status: JobStatus, err?: unknown, human?: HumanError): void {
    if (running === job) running = null;
    lastJob = job;
    if (status === 'failed') {
      const error = human ?? describeError(err);
      lastError = error;
      failed = true;
      retryable = unsupported() ? null : job;
      update(job, { status, error });
      haptics?.notify('error');
    } else {
      if (status === 'done') {
        retryable = null;
        haptics?.notify('success');
      }
      update(job, { status });
    }
    if (queue.length === 0) clearOfflineRetry();
    if (status === 'done') setBusy(false); // core resolved: the printer went idle (or silent)
    armRelease();
    emit();
    job.resolve(status);
  }

  async function run(job: Job, p: PrinterApi): Promise<void> {
    running = job;
    void app?.keepAwake(true).catch(() => {}); // screen lock is cosmetic; never fail a print over it
    update(job, { status: 'running' });
    try {
      for (const label of job.labels) {
        await p.print(label, {
          signal: job.controller.signal,
          onProgress: (progress) => update(job, { labelProgress: labelProgress(progress) }),
        });
        update(job, { done: job.view.done + 1, labelProgress: 0 });
      }
      finish(job, 'done');
    } catch (err) {
      finish(job, job.controller.signal.aborted ? 'cancelled' : 'failed', err);
    } finally {
      void app?.keepAwake(false).catch(() => {});
      pump();
    }
  }

  function cancelJob(job: Job): void {
    if (job.view.status === 'running') {
      job.controller.abort(); // run() settles it as 'cancelled'
      return;
    }
    const i = queue.indexOf(job);
    if (i < 0) return;
    queue.splice(i, 1);
    finish(job, 'cancelled');
  }

  function cancel(jobId?: number): void {
    const job =
      jobId === undefined
        ? (running ?? queue[0])
        : [running, ...queue].find((j) => j?.view.id === jobId);
    if (job) cancelJob(job);
  }

  function newJob(
    labels: readonly Bitmap1[],
    total: number,
    onProgress: Job['onProgress'],
    info?: JobInfo,
  ): Job & { done: Promise<JobStatus> } {
    let resolve: (status: JobStatus) => void = () => {};
    const done = new Promise<JobStatus>((r) => {
      resolve = r;
    });
    const id = nextJobId++;
    return {
      labels,
      info,
      onProgress,
      controller: new AbortController(),
      resolve,
      done,
      view: { id, total, done: 0, labelProgress: 0, status: 'queued' },
    };
  }

  /** Hand the job's media/offset to a transport that logs jobs (desktop). Never fails a print. */
  function tagJob(job: Job, t: Transport | null): void {
    if (!job.info || !t || !('jobInfo' in t)) return;
    try {
      (t as { jobInfo?: unknown }).jobInfo = job.info;
    } catch {
      /* diagnostics only */
    }
  }

  function jobInfo(media: PrintRequestOptions['media'], copies: number): JobInfo {
    return {
      media: media?.key ?? null,
      widthMm: media?.widthMm ?? null,
      lengthMm: media?.lengthMm ?? null,
      orientation: media?.orientation ?? null,
      offset: { ...settings().printOffset },
      copies,
    };
  }

  function enqueue(labels: readonly Bitmap1[], onProgress: Job['onProgress'], info?: JobInfo): PrintHandle {
    const job = newJob(labels, labels.length, onProgress, info);
    if (unsupported()) {
      // Fail fast: no queue, no retry, nothing to wait for.
      finish(job, 'failed', undefined, describeAvailability('unsupported'));
      return { jobId: job.view.id, done: job.done, cancel: () => {} };
    }
    queue.push(job);
    onProgress?.(job.view);
    emit();
    pump();
    return { jobId: job.view.id, done: job.done, cancel: () => cancelJob(job) };
  }

  /** Bitmaps → what the 384-dot head prints. Throws a 'bad-bitmap' PrinterError for a bitmap the head can't take. */
  function toHead(bitmaps: readonly Bitmap1[], media: PrintRequestOptions['media']): Bitmap1[] {
    if (media) return bitmaps.map((b) => toHeadBitmap(b, media, { offset: settings().printOffset }));
    const wrong = bitmaps.find((b) => b.width !== HEAD_WIDTH_DOTS);
    if (wrong) {
      throw new PrinterError('bad-bitmap', `bitmap is ${wrong.width} dots wide, not ${HEAD_WIDTH_DOTS}, and no media given`);
    }
    return [...bitmaps];
  }

  function print(bitmaps: readonly Bitmap1[], options: PrintRequestOptions = {}): PrintHandle {
    clearFailure();
    autoReconnect = true;
    const copies = Math.max(1, Math.floor(options.copies ?? 1));
    if (bitmaps.length === 0) {
      emit();
      return { jobId: 0, done: Promise.resolve('done'), cancel: () => {} };
    }
    let heads: Bitmap1[];
    try {
      heads = toHead(bitmaps, options.media);
    } catch (err) {
      // Fails before anything is queued or connected.
      const job = newJob([], bitmaps.length * copies, options.onProgress);
      finish(job, 'failed', err);
      return { jobId: job.view.id, done: job.done, cancel: () => {} };
    }
    return enqueue(
      heads.flatMap((b) => Array.from({ length: copies }, () => b)),
      options.onProgress,
      jobInfo(options.media, copies),
    );
  }

  function retry(): Promise<void> {
    const job = retryable;
    if (!job) return reconnect();
    clearFailure();
    autoReconnect = true;
    retryable = null;
    enqueue(job.labels.slice(job.view.done), job.onProgress, job.info);
    return Promise.resolve();
  }

  async function runAction(action: ErrorAction): Promise<void> {
    switch (action) {
      case 'retry':
        return retry();
      case 'reconnect':
        return reconnect();
      case 'scan':
        scan();
        return;
      case 'request-permission':
        return requestPermission();
      case 'open-settings':
      case 'turn-on-bluetooth': // Android opens the Bluetooth/app settings; the web has no way to, so it's a no-op there
        return openSettings();
      case 'switch-browser': // nothing to do: the UI shows which browser to use
        return;
    }
  }

  function clearError(): void {
    clearFailure();
    emit();
  }

  function dispose(): void {
    disposed = true;
    unsubscribeAvailability();
    unsubscribeSettings();
    clearOfflineRetry();
    scanHandle?.stop();
    scanHandle = null;
    for (const job of queue.splice(0)) finish(job, 'cancelled');
    running?.controller.abort();
    void disconnectQuietly(detach());
    listeners.clear();
  }

  // ------------------------------------------------------------ start

  const unsubscribeAvailability = printers.onAvailabilityChange(setAvailability);
  let keepConnectedMin = settings().keepConnectedMin;
  const unsubscribeSettings = (deps.onSettingsChange ?? subscribeSettings)(() => {
    const next = settings().keepConnectedMin;
    if (next === keepConnectedMin) return;
    keepConnectedMin = next;
    armRelease();
    emit();
  });
  loadAvailability();
  void refreshKnown();

  return {
    getSnapshot: () => snapshot,
    subscribe(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    scan,
    stopScan,
    connect,
    disconnect,
    forget,
    requestPermission,
    openSettings,
    print,
    cancel,
    runAction,
    clearError,
    dispose,
  };
}

// ---------------------------------------------------------------- app singleton

function appDeps(): PrinterStoreDeps {
  const platform = getPlatform();
  const mockOptions = mockPrinterRequest();
  return {
    printers: mockOptions ? createMockPrinters(mockOptions) : platform.printers,
    // The mock must not overwrite the real last-printer entry.
    storage: mockOptions || typeof localStorage === 'undefined' ? null : localStorage,
    app: platform.app,
    haptics: {
      notify: (kind) => {
        if (getSettings().haptics) platform.haptics.notify(kind);
      },
    },
    mock: mockOptions !== null,
  };
}


let current: InternalStore | null = null;
let offCurrent: (() => void) | null = null;
let offMockChange: (() => void) | null = null;
const outerListeners = new Set<() => void>();
let devOverride: Partial<PrinterSnapshot> | null = null;
let merged: { base: PrinterSnapshot; override: Partial<PrinterSnapshot>; value: PrinterSnapshot } | null = null;

function notifyOuter(): void {
  for (const cb of [...outerListeners]) cb();
}

function store(): InternalStore {
  if (!current) {
    // enableMockPrinter() after start: throw the store away and build the next one on demand.
    offMockChange ??= onMockPrinterChange(() => {
      offCurrent?.();
      current?.dispose();
      current = null;
      notifyOuter();
    });
    current = createPrinterStore(appDeps());
    offCurrent = current.subscribe(notifyOuter);
  }
  return current;
}

function getSnapshot(): PrinterSnapshot {
  const base = store().getSnapshot();
  if (!devOverride) return base;
  if (merged?.base !== base || merged.override !== devOverride) {
    merged = { base, override: devOverride, value: { ...base, ...devOverride } };
  }
  return merged.value;
}

const printerActions: PrinterActions = {
  scan: () => store().scan(),
  stopScan: () => store().stopScan(),
  connect: (d) => store().connect(d),
  disconnect: () => store().disconnect(),
  forget: (id) => store().forget(id),
  requestPermission: () => store().requestPermission(),
  openSettings: () => store().openSettings(),
  print: (bitmaps, options) => store().print(bitmaps, options),
  cancel: (jobId) => store().cancel(jobId),
  runAction: (action) => store().runAction(action),
  clearError: () => store().clearError(),
};

/** The app's printer store, for code outside React (agent bridge). Lazy: built on first use. */
export const printerStore: PrinterStore = {
  getSnapshot,
  subscribe(cb) {
    outerListeners.add(cb);
    return () => outerListeners.delete(cb);
  },
  ...printerActions,
};

/**
 * DEV ONLY (screenshots, dev lab): force snapshot fields on top of the live store, mock or real. Actions still go to the
 * live store. Pass null to remove the override.
 */
export function __devSetPrinterSnapshot(partial: Partial<PrinterSnapshot> | null): void {
  devOverride = partial;
  notifyOuter();
}

/** Printer state and actions for React. Every action resolves (never rejects); failures land in `lastError`. */
export function usePrinter(): UsePrinter {
  const snapshot = useSyncExternalStore(printerStore.subscribe, getSnapshot, getSnapshot);
  return useMemo(() => ({ ...snapshot, ...printerActions }), [snapshot]);
}
