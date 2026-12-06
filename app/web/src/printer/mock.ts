/**
 * Dev mock printer: a fake `PrinterPlatform` and `Transport` so every printer state can be shown without paper.
 * The transport works under core's real `Printer`: it takes the real encoded bytes and answers with busy/idle status
 * frames shaped like the P1L's (`3A 08 94 00 yy 3C 00 0A` busy, `3A 00 …` idle; see `parseStatus` in core).
 * Turn it on with `?mockPrinter=1` (plus `&mockScenario=…`) or `enableMockPrinter()`.
 */
import type { DeviceInfo, Transport } from '@p1l/core';
import {
  PlatformError,
  type BluetoothAvailability,
  type PrinterDevice,
  type PrinterPlatform,
  type ScanHandle,
} from '@/platform/types';
import type { ReportsBattery } from './battery';

export type MockScenario =
  | 'happy'
  | 'low-battery'
  | 'connect-fails'
  | 'known-offline'
  | 'print-fails'
  | 'off'
  | 'unauthorized'
  | 'unsupported';

export const MOCK_SCENARIOS: readonly MockScenario[] = [
  'happy',
  'low-battery',
  'connect-fails',
  'known-offline',
  'print-fails',
  'off',
  'unauthorized',
  'unsupported',
];

export interface MockPrinterOptions {
  scenario?: MockScenario;
}

/** Timings of the simulation (ms). A 30x50 label takes about 0.8 s to send plus `printMs`, so ~1.5 s. */
export const MOCK_TIMING = {
  connectMs: 800,
  printMs: 700,
  statusEveryMs: 400,
  /** Bytes stop arriving for this long → the label is complete and the "head" starts. */
  sendIdleMs: 60,
  /** Scan: how often a found printer's signal changes. */
  rssiEveryMs: 1000,
  /** 'off' / 'unauthorized': Bluetooth becomes ready this long after `openSettings()`. */
  settingsMs: 1000,
  /** 'known-offline': the printer is switched on this long after the first failed connect. */
  switchOnMs: 4000,
} as const;

/** What the mock scan finds, and when. */
export const MOCK_DEVICES: readonly (PrinterDevice & { readonly rssi: number; readonly at: number })[] = [
  { id: 'mock:3A1F', name: 'P1L-3A1F', rssi: -58, at: 700 },
  { id: 'mock:90C2', name: 'P1L-90C2', rssi: -74, at: 1600 },
  { id: 'mock:C7E4', name: 'P1L-C7E4', rssi: -87, at: 3200 },
];

/**
 * 'print-fails': a label's data write fails past this many bytes (about half a busy 30x50 label), or at its last chunk
 * for a label that encodes smaller. Writes 1–2 are the job and size headers.
 */
const FAIL_AT_BYTES = 6000;

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });
}

function statusFrame(busy: boolean, battery: number): Uint8Array {
  return new Uint8Array([0x3a, busy ? 0x08 : 0x00, 0x94, 0x00, 0x40 + Math.round(battery / 2), 0x3c, 0x00, 0x0a]);
}

export class MockTransport implements Transport, ReportsBattery {
  readonly kind = 'mock';
  readonly maxChunk = 180;
  readonly chunkDelayMs = 12;
  readonly batteryPercent: number;
  readonly #device: PrinterDevice;
  readonly #scenario: MockScenario;
  readonly #reachable: () => boolean;
  readonly #notify = new Set<(data: Uint8Array) => void>();
  readonly #drop = new Set<() => void>();
  readonly #timers = new Set<ReturnType<typeof setTimeout>>();
  #connected = false;
  #labelBytes = 0;
  #labelWrites = 0;
  #sendIdle: ReturnType<typeof setTimeout> | undefined;

  /** `reachable` is asked on each connect: false = the printer is switched off. */
  constructor(device: PrinterDevice, scenario: MockScenario, batteryPercent: number, reachable: () => boolean = () => true) {
    this.#device = device;
    this.#scenario = scenario;
    this.#reachable = reachable;
    this.batteryPercent = batteryPercent;
  }

  get connected(): boolean {
    return this.#connected;
  }

  async connect(options: { signal?: AbortSignal } = {}): Promise<DeviceInfo> {
    await sleep(MOCK_TIMING.connectMs, options.signal);
    // 'io' rather than 'connect-failed': that one means "off or out of range" and shows as offline.
    if (this.#scenario === 'connect-fails') throw new PlatformError('io', 'mock: Bluetooth stack error');
    if (!this.#reachable()) throw new PlatformError('device-not-found', 'mock: the printer is switched off');
    this.#connected = true;
    this.#later(0, () => this.#emit(false));
    return { id: this.#device.id, name: this.#device.name };
  }

  async disconnect(): Promise<void> {
    this.#stop();
  }

  async write(chunk: Uint8Array): Promise<void> {
    if (!this.#connected) throw new PlatformError('disconnected', 'mock: not connected');
    this.#labelBytes += chunk.length;
    this.#labelWrites++;
    const lastChunk = chunk.length < this.maxChunk;
    if (this.#scenario === 'print-fails' && this.#labelWrites > 2 && (this.#labelBytes > FAIL_AT_BYTES || lastChunk)) {
      this.#resetLabel();
      throw new PlatformError('write-failed', 'mock: write failed');
    }
    clearTimeout(this.#sendIdle);
    this.#sendIdle = this.#later(MOCK_TIMING.sendIdleMs, () => this.#printLabel());
  }

  onNotify(cb: (data: Uint8Array) => void): () => void {
    this.#notify.add(cb);
    return () => this.#notify.delete(cb);
  }

  onDisconnect(cb: () => void): () => void {
    this.#drop.add(cb);
    return () => this.#drop.delete(cb);
  }

  /** Dev/test: the printer reports busy or idle on its own (feed button, cover opened). */
  simulateStatus(busy: boolean): void {
    this.#emit(busy);
  }

  /** Dev/test: the link drops, as when the printer is switched off. */
  simulateDrop(): void {
    this.#stop();
    for (const cb of [...this.#drop]) cb();
  }

  #resetLabel(): void {
    this.#labelBytes = 0;
    this.#labelWrites = 0;
  }

  #printLabel(): void {
    this.#resetLabel();
    this.#emit(true);
    for (let t = MOCK_TIMING.statusEveryMs; t < MOCK_TIMING.printMs; t += MOCK_TIMING.statusEveryMs) {
      this.#later(t, () => this.#emit(true));
    }
    this.#later(MOCK_TIMING.printMs, () => this.#emit(false));
  }

  #emit(busy: boolean): void {
    const frame = statusFrame(busy, this.batteryPercent);
    for (const cb of [...this.#notify]) cb(frame);
  }

  #later(ms: number, fn: () => void): ReturnType<typeof setTimeout> {
    const timer = setTimeout(() => {
      this.#timers.delete(timer);
      fn();
    }, ms);
    this.#timers.add(timer);
    return timer;
  }

  #stop(): void {
    this.#connected = false;
    this.#resetLabel();
    for (const t of this.#timers) clearTimeout(t);
    this.#timers.clear();
  }
}

function mockScan(timeoutMs: number, onFound: (d: PrinterDevice) => void): ScanHandle {
  const timers: ReturnType<typeof setTimeout>[] = [];
  let finish = (): void => {};
  const done = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const stop = (): void => {
    timers.forEach(clearTimeout);
    finish();
  };
  for (const [i, d] of MOCK_DEVICES.entries()) {
    if (d.at >= timeoutMs) continue;
    timers.push(setTimeout(() => onFound({ id: d.id, name: d.name, rssi: d.rssi }), d.at));
    // The signal wanders a few dBm while the scan runs.
    for (let t = d.at + MOCK_TIMING.rssiEveryMs, n = 1; t < timeoutMs; t += MOCK_TIMING.rssiEveryMs, n++) {
      const rssi = d.rssi + ((n * 5 + i * 3) % 7) - 3;
      timers.push(setTimeout(() => onFound({ id: d.id, name: d.name, rssi }), t));
    }
  }
  timers.push(setTimeout(stop, timeoutMs));
  return { stop, done };
}

/**
 * A fake `PrinterPlatform` playing one scenario, with Android/desktop-style scanning. Starts with P1L-3A1F as a known
 * printer (so the store starts 'ready'). The store's idle release disconnects this transport like a real one.
 */
export function createMockPrinters({ scenario = 'happy' }: MockPrinterOptions = {}): PrinterPlatform {
  let availability: BluetoothAvailability =
    scenario === 'off' || scenario === 'unauthorized' || scenario === 'unsupported' ? scenario : 'ready';
  const listeners = new Set<(a: BluetoothAvailability) => void>();
  const setAvailability = (a: BluetoothAvailability): void => {
    availability = a;
    for (const cb of [...listeners]) cb(a);
  };
  const first = MOCK_DEVICES[0]!;
  let known: PrinterDevice[] = [{ id: first.id, name: first.name }];
  const battery = scenario === 'low-battery' ? 12 : 82;
  // 'known-offline': connects fail until the printer is "switched on", `switchOnMs` after the first failure. The store's
  // offline retry (every 5 s) then finds it.
  let poweredOn = scenario !== 'known-offline';
  let switchingOn = false;
  const reachable = (): boolean => {
    if (!poweredOn && !switchingOn) {
      switchingOn = true;
      setTimeout(() => {
        poweredOn = true;
      }, MOCK_TIMING.switchOnMs);
    }
    return poweredOn;
  };

  return {
    discovery: 'scan',
    scan: ({ timeoutMs = 15000, onFound }) => mockScan(timeoutMs, onFound),
    availability: async () => availability,
    onAvailabilityChange(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    async requestPermission() {
      if (availability === 'unauthorized') setAvailability('ready');
      return availability;
    },
    async openSettings() {
      if (availability === 'off' || availability === 'unauthorized') {
        setTimeout(() => setAvailability('ready'), MOCK_TIMING.settingsMs);
      }
    },
    knownDevices: async () => [...known],
    async forget(deviceId) {
      known = known.filter((d) => d.id !== deviceId);
    },
    async openTransport(device) {
      known = [{ id: device.id, name: device.name }, ...known.filter((d) => d.id !== device.id)];
      return new MockTransport(device, scenario, battery, reachable);
    },
  };
}

// ---------------------------------------------------------------- switching the app to the mock

let requested: MockPrinterOptions | null = null;
const changeListeners = new Set<() => void>();

/** Use the mock printer from now on (dev lab, screenshots). Call again to switch scenario; the store restarts. */
export function enableMockPrinter(options: MockPrinterOptions = {}): void {
  requested = options;
  for (const cb of [...changeListeners]) cb();
}

/** Called after `enableMockPrinter()`. Returns unsubscribe. */
export function onMockPrinterChange(cb: () => void): () => void {
  changeListeners.add(cb);
  return () => changeListeners.delete(cb);
}

const isScenario = (s: string | null): s is MockScenario => MOCK_SCENARIOS.some((m) => m === s);

/** The mock the app should use: `enableMockPrinter()` first, else `?mockPrinter=1`. Null means real printers. */
export function mockPrinterRequest(search: string = typeof location === 'undefined' ? '' : location.search): MockPrinterOptions | null {
  if (requested) return requested;
  const params = new URLSearchParams(search);
  if (params.get('mockPrinter') !== '1') return null;
  const options: MockPrinterOptions = {};
  const scenario = params.get('mockScenario');
  if (isScenario(scenario)) options.scenario = scenario;
  return options;
}
