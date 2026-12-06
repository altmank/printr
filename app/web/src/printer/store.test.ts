import {
  createBitmap1,
  getDot,
  headLeft,
  setDot,
  type Bitmap1,
  type PrinterApi,
  type PrintOptions,
  type Transport,
} from '@p1l/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BluetoothAvailability, PrinterDevice } from '@/platform/types';
import { createMockPrinters, MockTransport, type MockPrinterOptions } from './mock';
import {
  AVAILABILITY_TIMEOUT_MS,
  createPrinterStore,
  LAST_DEVICE_KEY,
  OFFLINE_RETRY_MS,
  SCAN_TIMEOUT_MS,
  type PrinterStoreDeps,
} from './store';
import type { PrinterState, PrintJob } from './types';

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

function setup(mock: MockPrinterOptions = {}, extra: Partial<PrinterStoreDeps> = {}) {
  const printers = createMockPrinters(mock);
  const transports: MockTransport[] = [];
  const openTransport = printers.openTransport.bind(printers);
  printers.openTransport = async (d: PrinterDevice): Promise<Transport> => {
    const t = await openTransport(d);
    if (t instanceof MockTransport) transports.push(t);
    return t;
  };
  const haptics = { notify: vi.fn() };
  const app = { keepAwake: vi.fn(async () => {}) };
  const storage = memoryStorage();
  const cfg: TestSettings = { printOffset: { x: 0, y: 0 }, keepConnectedMin: 5 };
  const settingsCbs = new Set<() => void>();
  /** Change "Keep printer connected", as the Settings screen does. */
  const setKeep = (min: number | null): void => {
    cfg.keepConnectedMin = min;
    settingsCbs.forEach((cb) => cb());
  };
  const store = createPrinterStore({
    printers,
    storage,
    haptics,
    app,
    settings: () => cfg,
    onSettingsChange: (cb) => {
      settingsCbs.add(cb);
      return () => settingsCbs.delete(cb);
    },
    mock: true,
    ...extra,
  });
  stores.push(store);
  /** Every state the store went through, in order. */
  const states: PrinterState[] = [store.getSnapshot().state];
  store.subscribe(() => states.push(store.getSnapshot().state));
  return { store, printers, transports, haptics, app, storage, states, setKeep, snap: () => store.getSnapshot() };
}

interface TestSettings {
  printOffset: { x: number; y: number };
  keepConnectedMin: number | null;
}
const settingsOf = (s: Partial<TestSettings>) => (): TestSettings => ({
  printOffset: { x: 0, y: 0 },
  keepConnectedMin: 5,
  ...s,
});
const MIN = 60_000;

const stores: { dispose(): void }[] = [];

/** A PrinterApi that records what it was asked to print. */
function recorder(printed: Bitmap1[]) {
  return (): PrinterApi => ({
    device: null,
    connected: true,
    status: null,
    connect: async () => P1,
    disconnect: async () => {},
    onStatus: () => () => {},
    print: async (bitmap: Bitmap1, options?: PrintOptions) => {
      options?.onProgress?.({ phase: 'done', sent: 1, total: 1 });
      printed.push(bitmap);
    },
  });
}
/** A 30x50 label with stripes, so it encodes to a realistic ~11 kB (~0.8 s to send) instead of collapsing. */
function label(): Bitmap1 {
  const bmp = createBitmap1(384, 240);
  for (let y = 0; y < bmp.height; y++) for (let x = 0; x < bmp.width; x++) if ((x + y) % 16 < 5) setDot(bmp, x, y, true);
  return bmp;
}
const P1 = { id: 'mock:3A1F', name: 'P1L-3A1F' };
const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  stores.splice(0).forEach((s) => s.dispose());
  vi.useRealTimers();
});

describe('availability', () => {
  it('starts ready with the known printer, without connecting', async () => {
    const { snap, transports } = setup();
    await tick();
    expect(snap()).toMatchObject({ state: 'ready', device: P1, known: [P1], mock: true, job: null, releaseAt: null });
    expect(snap()).not.toHaveProperty('discovery');
    expect(transports).toHaveLength(0);
  });

  it('prefers the last-used printer among the known ones, and ignores non-P1L devices', async () => {
    const { printers, storage } = setup();
    const known = [{ id: 'hp', name: 'HP Mouse' }, P1, { id: 'mock:90C2', name: 'P1L-90C2' }];
    printers.knownDevices = async () => known;
    storage.setItem(LAST_DEVICE_KEY, JSON.stringify(known[2]));
    const store = createPrinterStore({ printers, storage });
    stores.push(store);
    await tick();
    expect(store.getSnapshot()).toMatchObject({ state: 'ready', device: known[2] });
  });

  it('is disconnected when no P1L is known', async () => {
    const { printers } = setup();
    printers.knownDevices = async () => [{ id: 'hp', name: 'HP Mouse' }];
    const store = createPrinterStore({ printers });
    stores.push(store);
    await tick();
    expect(store.getSnapshot()).toMatchObject({ state: 'disconnected', device: null });
  });

  it('never waits on a hanging availability()', async () => {
    const { printers } = setup();
    printers.availability = () => new Promise(() => {});
    const store = createPrinterStore({ printers, settings: settingsOf({}) });
    stores.push(store);
    await tick();
    expect(store.getSnapshot().state).toBe('ready');
    const handle = store.print([label()]);
    await tick(800 + 2500);
    await expect(handle.done).resolves.toBe('done');
    await tick(AVAILABILITY_TIMEOUT_MS);
    expect(store.getSnapshot().state).toBe('connected'); // the late answer never arrives; nothing changed
  });

  it.each(['off', 'unauthorized', 'unsupported'] as const)('maps %s to its state', async (scenario) => {
    const { snap } = setup({ scenario });
    await tick();
    expect(snap().state).toBe(scenario);
  });

  describe('unsupported is final', () => {
    /** availability() and knownDevices() resolve when the test says so. */
    function deferred() {
      const { printers } = setup();
      let answer: (a: 'unsupported') => void = () => {};
      let list: (d: PrinterDevice[]) => void = () => {};
      printers.availability = () => new Promise((r) => (answer = r));
      printers.knownDevices = () => new Promise((r) => (list = r));
      const store = createPrinterStore({ printers, storage: memoryStorage(), settings: settingsOf({}) });
      stores.push(store);
      return { store, answer: () => answer('unsupported'), list: () => list([P1]) };
    }

    it('availability first, then known devices', async () => {
      const { store, answer, list } = deferred();
      answer();
      await tick();
      list();
      await tick();
      expect(store.getSnapshot()).toMatchObject({ state: 'unsupported', known: [P1] });
    });

    it('known devices first, then availability (also after the 3 s assumption)', async () => {
      const { store, answer, list } = deferred();
      list();
      await tick(AVAILABILITY_TIMEOUT_MS);
      expect(store.getSnapshot().state).toBe('ready');
      answer();
      await tick();
      expect(store.getSnapshot()).toMatchObject({ state: 'unsupported', device: P1 });
    });

    it('a later change to unsupported fails waiting jobs, and nothing moves it back', async () => {
      const { printers, transports } = setup();
      let emitAvailability: (a: BluetoothAvailability) => void = () => {};
      printers.onAvailabilityChange = (cb) => {
        emitAvailability = cb;
        return () => {};
      };
      printers.knownDevices = async () => []; // nothing to connect to: the job waits
      const store = createPrinterStore({ printers, settings: settingsOf({}) });
      stores.push(store);
      await tick();
      const job = store.print([label()]);
      expect(store.getSnapshot().job).toMatchObject({ status: 'queued' });
      emitAvailability('unsupported');
      await expect(job.done).resolves.toBe('failed');
      expect(store.getSnapshot()).toMatchObject({
        state: 'unsupported',
        job: { status: 'failed', error: { code: 'bluetooth-unsupported' } },
      });
      emitAvailability('ready');
      await store.connect(P1);
      await tick(5000);
      expect(store.getSnapshot().state).toBe('unsupported');
      expect(transports).toHaveLength(0);
    });

    it('print() fails fast with the unsupported message, without queueing or connecting', async () => {
      const { store, snap, transports } = setup({ scenario: 'unsupported' });
      await tick();
      const handle = store.print([label()]);
      await expect(handle.done).resolves.toBe('failed');
      expect(snap()).toMatchObject({
        state: 'unsupported',
        lastError: { code: 'bluetooth-unsupported' },
        job: { id: handle.jobId, status: 'failed' },
      });
      await store.runAction('retry');
      await tick(10_000);
      expect(transports).toHaveLength(0);
      expect(snap().state).toBe('unsupported');
    });
  });

  it('becomes disconnected once permission is granted', async () => {
    const { store, snap } = setup({ scenario: 'unauthorized' });
    await tick();
    await store.runAction('request-permission');
    expect(snap().state).toBe('ready');
  });

  it('follows availability changes (turned on in settings)', async () => {
    const { store, snap } = setup({ scenario: 'off' });
    await tick();
    await store.runAction('turn-on-bluetooth');
    expect(snap().state).toBe('off');
    await tick(1000);
    expect(snap().state).toBe('ready');
  });

  it('replaces the snapshot only on change', async () => {
    const { store } = setup();
    await tick();
    const before = store.getSnapshot();
    store.clearError();
    store.stopScan();
    expect(store.getSnapshot()).toBe(before);
  });
});

describe('scan', () => {
  it('lists found printers strongest first, then stops after the timeout', async () => {
    const { store, snap } = setup();
    await tick();
    store.scan();
    expect(snap().state).toBe('scanning');
    await tick(1700);
    expect(snap().found.map((d) => d.name)).toEqual(['P1L-3A1F', 'P1L-90C2']);
    await tick(SCAN_TIMEOUT_MS);
    expect(snap().state).toBe('ready');
    expect(snap().found).toHaveLength(3);
    const rssi = snap().found.map((d) => d.rssi ?? -999);
    expect([...rssi].sort((a, b) => b - a)).toEqual(rssi);
  });

  it('stopScan ends the scan', async () => {
    const { store, snap } = setup();
    await tick();
    store.scan();
    store.stopScan();
    expect(snap().state).toBe('ready');
  });
});

describe('connect', () => {
  it('goes connecting → connected, remembers the device and reports battery', async () => {
    const { store, snap, storage } = setup();
    await tick();
    const done = store.connect(P1);
    expect(snap()).toMatchObject({ state: 'connecting', device: P1 });
    await tick(800);
    await done;
    expect(snap()).toMatchObject({ state: 'connected', device: P1, battery: 82 });
    expect(JSON.parse(storage.getItem(LAST_DEVICE_KEY) ?? '')).toEqual(P1);
  });

  it('reports the mock low battery', async () => {
    const { store, snap } = setup({ scenario: 'low-battery' });
    await tick();
    await Promise.all([store.connect(P1), tick(800)]);
    expect(snap().battery).toBe(12);
  });

  it('a failure becomes the error state, and the next action leaves it', async () => {
    const { store, snap } = setup({ scenario: 'connect-fails' });
    await tick();
    await Promise.all([store.connect(P1), tick(800)]);
    expect(snap()).toMatchObject({ state: 'error', device: P1, lastError: { code: 'io', action: 'retry' } });
    store.clearError();
    expect(snap()).toMatchObject({ state: 'ready', lastError: null });
  });

  it('a dropped link while idle goes back to ready', async () => {
    const { store, snap, transports } = setup();
    await tick();
    await Promise.all([store.connect(P1), tick(800)]);
    transports[0]!.simulateDrop();
    expect(snap()).toMatchObject({ state: 'ready', device: P1, battery: null });
  });

  it('a printer that is off is offline, calmly, and a waiting job prints once it is on', async () => {
    const { store, snap, states } = setup({ scenario: 'known-offline' });
    await tick();
    const handle = store.print([label()]);
    await tick(800);
    expect(snap()).toMatchObject({ state: 'offline', device: P1, lastError: null, job: { status: 'queued' } });
    await tick(OFFLINE_RETRY_MS + 800);
    expect(snap().state).toBe('printing');
    await tick(2500);
    await expect(handle.done).resolves.toBe('done');
    expect(states).not.toContain('error');
    // The quiet retry doesn't blink: offline → printing, no 'connecting' in between.
    const firstOffline = states.indexOf('offline');
    expect(states.slice(firstOffline, states.indexOf('printing'))).toEqual(['offline']);
  });

  it('an explicit connect to an offline printer also ends offline, not in error', async () => {
    const { store, snap } = setup({ scenario: 'known-offline' });
    await tick();
    await Promise.all([store.connect(P1), tick(800)]);
    expect(snap()).toMatchObject({ state: 'offline', lastError: null });
    await tick(4000);
    await Promise.all([store.connect(P1), tick(800)]);
    expect(snap().state).toBe('connected');
  });

  it('disconnect() releases the link now and stays ready, without reconnecting', async () => {
    const { store, snap, states, transports } = setup();
    await tick();
    await Promise.all([store.connect(P1), tick(800)]);
    states.splice(0);
    await store.disconnect();
    expect(snap()).toMatchObject({ state: 'ready', device: P1, releaseAt: null });
    expect(transports[0]!.connected).toBe(false);
    await tick(2000);
    expect(transports).toHaveLength(1);
    expect(states).toEqual(['ready']);
  });

  it('the chooser is gone: no choose() action, and reconnect with nothing known scans', async () => {
    const { store, snap } = setup();
    await tick();
    expect(store).not.toHaveProperty('choose');
    await store.forget(P1.id);
    await store.runAction('reconnect');
    expect(snap().state).toBe('scanning');
  });
});

describe('keep connected (idle release)', () => {
  it('releases an idle link after keepConnectedMin, straight to ready', async () => {
    const { store, snap, states, transports } = setup();
    await tick();
    await Promise.all([store.connect(P1), tick(800)]);
    const connectedAt = Date.now();
    expect(snap().releaseAt).toBe(connectedAt + 5 * MIN);
    states.splice(0);
    await tick(5 * MIN - 1);
    expect(snap().state).toBe('connected');
    await tick(1);
    expect(snap()).toMatchObject({ state: 'ready', device: P1, releaseAt: null });
    expect(transports[0]!.connected).toBe(false);
    expect(states).toEqual(['ready']);
  });

  it('counts from the end of a job; releaseAt is null while printing', async () => {
    const { store, snap, states, transports } = setup();
    await tick();
    states.splice(0);
    const releaseAts: (number | null)[] = [];
    store.subscribe(() => releaseAts.push(store.getSnapshot().releaseAt));
    let doneAt = 0;
    const job = store.print([label()], {
      onProgress: (j) => {
        if (j.status === 'done') doneAt = Date.now();
      },
    });
    await tick(800 + 300);
    expect(snap()).toMatchObject({ state: 'printing', releaseAt: null });
    await tick(2500);
    await expect(job.done).resolves.toBe('done');
    expect(snap()).toMatchObject({ state: 'connected', releaseAt: doneAt + 5 * MIN });
    // Nothing set a countdown while the job ran.
    expect(releaseAts.slice(0, releaseAts.indexOf(doneAt + 5 * MIN)).every((r) => r === null)).toBe(true);
    await tick(5 * MIN);
    expect(snap().state).toBe('ready');
    // The next print reconnects by itself.
    const next = store.print([label()]);
    await tick(800 + 2500);
    await expect(next.done).resolves.toBe('done');
    expect(transports).toHaveLength(2);
    expect(states).not.toContain('disconnected');
    expect(states).not.toContain('error');
  });

  it('follows the setting live: 5 → 1 → Always (null) → 2', async () => {
    const { store, snap, setKeep, transports } = setup();
    await tick();
    await Promise.all([store.connect(P1), tick(800)]);
    await tick(30_000);
    setKeep(1);
    expect(snap().releaseAt).toBe(Date.now() + MIN);
    await tick(30_000);
    setKeep(null);
    expect(snap().releaseAt).toBeNull();
    await tick(60 * MIN);
    expect(snap().state).toBe('connected');
    setKeep(2);
    expect(snap().releaseAt).toBe(Date.now() + 2 * MIN);
    await tick(2 * MIN);
    expect(snap().state).toBe('ready');
    expect(transports[0]!.connected).toBe(false);
  });

  it('ignores settings changes that leave keepConnectedMin alone', async () => {
    const { store, snap, setKeep } = setup();
    await tick();
    await Promise.all([store.connect(P1), tick(800)]);
    const releaseAt = snap().releaseAt;
    await tick(60_000);
    setKeep(5); // same value: e.g. another setting was changed
    expect(snap().releaseAt).toBe(releaseAt);
  });

  it('never releases while the printer reports busy, and counts again once it is idle', async () => {
    const { store, snap, setKeep, transports } = setup();
    await tick();
    await Promise.all([store.connect(P1), tick(800)]);
    setKeep(1);
    await tick(50_000);
    transports[0]!.simulateStatus(true); // e.g. the feed button
    expect(snap().releaseAt).toBeNull();
    for (let i = 0; i < 10; i++) {
      await tick(1000);
      transports[0]!.simulateStatus(true);
    }
    expect(snap().state).toBe('connected');
    transports[0]!.simulateStatus(false);
    const idleAt = Date.now();
    expect(snap().releaseAt).toBe(idleAt + MIN);
    await tick(MIN);
    expect(snap().state).toBe('ready');
  });

  it('treats status silence after busy as idle (the real P1L sends no final idle frame)', async () => {
    const { store, snap, setKeep, transports } = setup();
    await tick();
    await Promise.all([store.connect(P1), tick(800)]);
    setKeep(1);
    await tick(100); // the connect-time idle frame
    transports[0]!.simulateStatus(true);
    expect(snap().releaseAt).toBeNull();
    await tick(1500);
    expect(snap().releaseAt).toBe(Date.now() + MIN);
  });
});

describe('print', () => {
  it('auto-reconnects to the known printer, prints, and reports progress', async () => {
    const { store, snap, haptics, app } = setup();
    await tick();
    const seen: PrintJob[] = [];
    const handle = store.print([label()], { onProgress: (j) => seen.push(j) });
    expect(snap().state).toBe('connecting');
    expect(snap().job).toMatchObject({ status: 'queued', total: 1, done: 0 });
    await tick(800);
    expect(snap().state).toBe('printing');
    await tick(3000);
    await expect(handle.done).resolves.toBe('done');
    expect(snap()).toMatchObject({ state: 'connected', job: { status: 'done', done: 1, total: 1 } });
    const progress = seen.map((j) => j.labelProgress);
    expect(Math.max(...progress)).toBe(1);
    expect(progress.some((p) => p > 0 && p < 1)).toBe(true);
    expect(haptics.notify).toHaveBeenCalledWith('success');
    expect(app.keepAwake.mock.calls).toEqual([[true], [false]]);
  });

  it('places each bitmap on the head with the calibration offset', async () => {
    const printed: Bitmap1[] = [];
    const media = { orientation: 'portrait', headDots: 240 } as const;
    const { store } = setup({}, { makePrinter: recorder(printed), settings: settingsOf({ printOffset: { x: 5, y: 2 } }) });
    await tick();
    const design = createBitmap1(240, 100);
    setDot(design, 0, 0, true);
    await Promise.all([store.print([design], { media }).done, tick(800)]);
    expect(printed).toHaveLength(1);
    expect(printed[0]!.width).toBe(384);
    expect(getDot(printed[0]!, headLeft(media) + 5, 2)).toBeTruthy();
  });

  it('hands each job’s media and offset to a transport with a jobInfo slot (desktop job log)', async () => {
    const printed: Bitmap1[] = [];
    const seen: unknown[] = [];
    const { store, printers } = setup({}, { makePrinter: recorder(printed), settings: settingsOf({ printOffset: { x: 3, y: -1 } }) });
    const open = printers.openTransport.bind(printers);
    printers.openTransport = async (d: PrinterDevice): Promise<Transport> => {
      const t = await open(d);
      Object.defineProperty(t, 'jobInfo', { configurable: true, get: () => seen.at(-1), set: (v) => void seen.push(v) });
      return t;
    };
    await tick();
    const media = { key: '30x50', widthMm: 50, lengthMm: 30, orientation: 'landscape', headDots: 384 } as const;
    await Promise.all([store.print([createBitmap1(384, 240)], { media, copies: 2 }).done, tick(1600)]);
    expect(printed).toHaveLength(2);
    expect(seen).toEqual([
      { media: '30x50', widthMm: 50, lengthMm: 30, orientation: 'landscape', offset: { x: 3, y: -1 }, copies: 2 },
    ]);
  });

  it('leaves transports without a jobInfo slot alone', async () => {
    const printed: Bitmap1[] = [];
    const { store, transports } = setup({}, { makePrinter: recorder(printed) });
    await tick();
    await Promise.all([store.print([label()], { media: { orientation: 'landscape', headDots: 384 } }).done, tick(800)]);
    expect(printed).toHaveLength(1);
    expect(transports.every((t) => !('jobInfo' in t))).toBe(true);
  });

  it('fails a bitmap that isn’t head-wide when no media is given, without connecting', async () => {
    const { store, snap, transports } = setup();
    await tick();
    const handle = store.print([createBitmap1(240, 100)], { copies: 2 });
    await expect(handle.done).resolves.toBe('failed');
    expect(snap()).toMatchObject({
      state: 'error',
      lastError: { code: 'bad-bitmap' },
      job: { id: handle.jobId, total: 2, status: 'failed', error: { code: 'bad-bitmap' } },
    });
    expect(transports).toHaveLength(0);
  });

  it('cancel(jobId) cancels that job; cancel() the running or first queued one', async () => {
    const { store } = setup();
    await tick();
    await store.forget(P1.id); // nothing to connect to: jobs wait
    const a = store.print([label()]);
    const b = store.print([label()]);
    const c = store.print([label()]);
    store.cancel(b.jobId);
    await expect(b.done).resolves.toBe('cancelled');
    store.cancel();
    await expect(a.done).resolves.toBe('cancelled');
    await Promise.all([store.connect(P1), tick(800)]);
    await tick(300);
    store.cancel();
    await expect(c.done).resolves.toBe('cancelled');
  });

  it('waits while there is no printer to reconnect to, then prints once one connects', async () => {
    const { store, snap } = setup();
    await tick();
    await store.forget(P1.id);
    const handle = store.print([label()]);
    await tick(5000);
    expect(snap()).toMatchObject({ state: 'disconnected', job: { status: 'queued' } });
    await Promise.all([store.connect(P1), tick(800)]);
    await tick(3000);
    await expect(handle.done).resolves.toBe('done');
  });

  it('runs jobs one at a time, in order', async () => {
    const { store } = setup();
    await tick();
    const order: number[] = [];
    const a = store.print([label()]);
    const b = store.print([label()]);
    void a.done.then(() => order.push(a.jobId));
    void b.done.then(() => order.push(b.jobId));
    await tick(800 + 2500);
    expect(order).toEqual([a.jobId]);
    await tick(2500);
    expect(order).toEqual([a.jobId, b.jobId]);
  });

  it('expands bitmaps × copies, in order', async () => {
    const printed: Bitmap1[] = [];
    const { store, snap } = setup({}, { makePrinter: recorder(printed) });
    await tick();
    const [x, y] = [label(), label()];
    const handle = store.print([x, y], { copies: 3 });
    await tick(800);
    await expect(handle.done).resolves.toBe('done');
    expect(printed).toEqual([x, x, x, y, y, y]);
    expect(printed[2]).toBe(x);
    expect(printed[3]).toBe(y);
    expect(snap().job).toMatchObject({ total: 6, done: 6, status: 'done' });
  });

  it('cancel() aborts the running job', async () => {
    const { store, snap, haptics } = setup();
    await tick();
    const handle = store.print([label(), label()]);
    await tick(800 + 300);
    expect(snap().state).toBe('printing');
    handle.cancel();
    await expect(handle.done).resolves.toBe('cancelled');
    expect(snap()).toMatchObject({ state: 'connected', job: { status: 'cancelled', done: 0 } });
    expect(haptics.notify).not.toHaveBeenCalled();
  });

  it('cancel() removes a queued job', async () => {
    const { store } = setup();
    await tick();
    const a = store.print([label()]);
    const b = store.print([label()]);
    b.cancel();
    await expect(b.done).resolves.toBe('cancelled');
    await tick(4000);
    await expect(a.done).resolves.toBe('done');
  });

  it('a failure fails the job with a human error; retry re-queues it', async () => {
    const { store, snap, haptics } = setup({ scenario: 'print-fails' });
    await tick();
    const handle = store.print([label()]);
    await tick(3000);
    await expect(handle.done).resolves.toBe('failed');
    expect(snap()).toMatchObject({
      state: 'error',
      lastError: { code: 'write-failed', action: 'retry' },
      job: { id: handle.jobId, status: 'failed', error: { code: 'write-failed' } },
    });
    expect(haptics.notify).toHaveBeenCalledWith('error');
    await store.runAction('retry');
    expect(snap().state).toBe('printing');
    expect(snap().job).toMatchObject({ id: handle.jobId + 1, total: 1 });
  });

  it('a link drop fails the running job and reconnects for the queued one', async () => {
    const { store, transports } = setup();
    await tick();
    const a = store.print([label()]);
    const b = store.print([label()]);
    await tick(800 + 300);
    transports[0]!.simulateDrop();
    await expect(a.done).resolves.toBe('failed');
    await tick(800 + 3000);
    expect(transports).toHaveLength(2);
    await expect(b.done).resolves.toBe('done');
  });

  it('prints after a drop by reconnecting to the last device', async () => {
    const { store, snap, transports } = setup();
    await tick();
    await Promise.all([store.connect(P1), tick(800)]);
    transports[0]!.simulateDrop();
    const handle = store.print([label()]);
    expect(snap()).toMatchObject({ state: 'connecting', device: P1 });
    await tick(800 + 3000);
    await expect(handle.done).resolves.toBe('done');
  });
});

describe('printerStore singleton', () => {
  it('dev snapshot override works on the real platform and on the mock', async () => {
    vi.stubGlobal('localStorage', memoryStorage()); // the real web platform keeps known printers there
    const { __devSetPrinterSnapshot, printerStore } = await import('./store');
    const { enableMockPrinter } = await import('./mock');
    const seen = vi.fn();
    const off = printerStore.subscribe(seen);

    expect(printerStore.getSnapshot().mock).toBe(false);
    __devSetPrinterSnapshot({ state: 'printing', battery: 40 });
    const forced = printerStore.getSnapshot();
    expect(forced).toMatchObject({ state: 'printing', battery: 40, mock: false });
    expect(printerStore.getSnapshot()).toBe(forced);

    enableMockPrinter({ scenario: 'low-battery' });
    await tick();
    expect(printerStore.getSnapshot()).toMatchObject({ state: 'printing', mock: true });
    __devSetPrinterSnapshot(null);
    await tick();
    expect(printerStore.getSnapshot()).toMatchObject({ state: 'ready', mock: true });
    expect(seen).toHaveBeenCalled();

    off();
    enableMockPrinter({ scenario: 'happy' }); // leaves the singleton torn down for other tests
    vi.unstubAllGlobals();
  });
});
