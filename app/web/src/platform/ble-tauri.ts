/**
 * Desktop (Tauri) printing over native BLE: app/desktop/src-tauri/src/ble.rs (btleplug → WinRT, the stack
 * python/p1l's bleak uses — the path proven to feed labels fully).
 *
 * Like the Capacitor transport, it writes exactly what core's Printer gives it: one awaited WinRT
 * WriteWithoutResponse per chunk; chunking (MTU − 3) and the 12 ms pacing are the Printer's.
 * `writeJob()` replays a whole schedule in Rust instead, for feed experiments; `trace()` returns the Rust-side
 * wire trace in core's TraceEvent shape, so it can be diffed against Python's.
 */
import { P1L_BLE, type DeviceInfo, type Transport } from '@p1l/core';
import type { KnownDevices } from './known-devices.ts';
import { chunkCount, type JobPacing } from './types.ts';
import {
  PlatformError,
  type BluetoothAvailability,
  type PlatformErrorCode,
  type PrinterDevice,
  type PrinterPlatform,
  type ScanHandle,
} from './types.ts';

/** The two Tauri calls we use (`invoke`, `listen` from @tauri-apps/api). Injected so tests need no Tauri. */
export interface TauriApi {
  invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T>;
  listen<T>(event: string, cb: (payload: T) => void): Promise<() => void>;
}

interface ConnectInfo {
  readonly id: string;
  readonly name: string;
  readonly mtu: number;
}

interface Found {
  readonly id: string;
  readonly name: string;
  readonly rssi: number | null;
}

const ATT_OVERHEAD = 3;
/** Used when the platform reports no MTU (btleplug returns the 23-byte default before a session exists). */
const DEFAULT_MTU = 23;
const DEFAULT_SCAN_MS = 15_000;
const CODES: readonly PlatformErrorCode[] = [
  'bluetooth-unavailable',
  'permission-denied',
  'device-not-found',
  'connect-failed',
  'disconnected',
  'write-failed',
];

/** Rust errors are "code: detail" strings (ble.rs); turn them into PlatformError. */
export function toPlatformError(e: unknown, fallback: PlatformErrorCode): PlatformError {
  if (e instanceof PlatformError) return e;
  const text = e instanceof Error ? e.message : String(e);
  const code = CODES.find((c) => text.startsWith(`${c}:`)) ?? fallback;
  return new PlatformError(code, text.replace(/^[a-z-]+:\s*/, ''), { cause: e });
}

export class TauriBleTransport implements Transport {
  readonly kind = 'tauri-ble';
  readonly chunkDelayMs: number = P1L_BLE.chunkDelayMs;
  #mtu = DEFAULT_MTU;
  #connected = false;
  readonly #notify = new Set<(data: Uint8Array) => void>();
  readonly #dropped = new Set<() => void>();
  #unlisten: Array<() => void> = [];

  constructor(
    private readonly api: TauriApi,
    readonly device: PrinterDevice,
    private readonly onConnected?: (info: DeviceInfo) => void,
  ) {}

  get maxChunk(): number {
    return this.#mtu - ATT_OVERHEAD;
  }

  get connected(): boolean {
    return this.#connected;
  }

  async connect(options?: { signal?: AbortSignal }): Promise<DeviceInfo> {
    options?.signal?.throwIfAborted();
    if (this.#connected) return { id: this.device.id, name: this.device.name };
    this.#stopListening();
    // Listen before connecting: the first status frame can arrive as soon as ae02 is subscribed.
    this.#unlisten = await Promise.all([
      this.api.listen<number[]>('ble://notify', (data) => {
        const bytes = Uint8Array.from(data);
        for (const cb of [...this.#notify]) cb(bytes);
      }),
      this.api.listen<string>('ble://disconnected', (id) => {
        if (id !== this.device.id || !this.#connected) return;
        this.#connected = false;
        this.#stopListening();
        for (const cb of [...this.#dropped]) cb();
      }),
    ]);
    try {
      const info = await this.api.invoke<ConnectInfo>('ble_connect', { id: this.device.id });
      this.#mtu = info.mtu > DEFAULT_MTU ? info.mtu : DEFAULT_MTU;
      this.#connected = true;
      const device = { id: info.id, name: info.name || this.device.name };
      this.onConnected?.(device);
      if (options?.signal?.aborted) {
        await this.disconnect();
        options.signal.throwIfAborted();
      }
      return device;
    } catch (e) {
      this.#stopListening();
      if (options?.signal?.aborted) throw options.signal.reason;
      throw toPlatformError(e, 'connect-failed');
    }
  }

  async disconnect(): Promise<void> {
    const was = this.#connected;
    this.#connected = false;
    this.#stopListening();
    if (was) await this.api.invoke('ble_disconnect').catch(() => undefined);
  }

  async write(chunk: Uint8Array): Promise<void> {
    if (!this.#connected) throw new PlatformError('disconnected', 'Not connected');
    if (chunk.length > this.maxChunk) {
      throw new PlatformError('write-failed', `Chunk of ${chunk.length} B exceeds maxChunk ${this.maxChunk}`);
    }
    try {
      await this.api.invoke('ble_write', { data: Array.from(chunk) });
    } catch (e) {
      throw toPlatformError(e, 'write-failed');
    }
  }

  /**
   * Start-to-start period of a job's chunks when the caller gives no `at` schedule. Measured on the phone running the
   * official app's loop (write, wait until the stack accepts it, 12 ms): 245 B every ~23 ms printed cleanly, where
   * Windows at 12 ms after each write (~15 ms start-to-start) overran the printer on real-size labels (blank feed).
   */
  jobPeriodMs = 23;

  /**
   * Extra facts recorded in the next jobs' desktop wire log (`<app data>/logs/jobs/*.trace.json`), e.g.
   * `{ media, offset }`. The print flow sets it before printing; it is only logged, never sent to the printer.
   */
  jobInfo: Record<string, unknown> | null = null;

  /**
   * Streams a job from Rust (free of JS timers): each packet chunked to `maxChunk` separately, paced by `at`
   * (default: one chunk every `jobPeriodMs`), then (optionally) disconnects `disconnectAfterMs` later.
   */
  async writeJob(
    packets: readonly Uint8Array[],
    opts: JobPacing & { disconnectAfterMs?: number } = {},
  ): Promise<void> {
    if (!this.#connected) throw new PlatformError('disconnected', 'Not connected');
    try {
      const maxChunk = Math.min(opts.maxChunk ?? this.maxChunk, this.maxChunk);
      await this.api.invoke('ble_write_job', {
        packets: packets.map((p) => Array.from(p)),
        maxChunk,
        gapMs: opts.gapMs ?? this.chunkDelayMs,
        at: opts.at ? [...opts.at] : Array.from({ length: chunkCount(packets, maxChunk) }, (_, i) => i * this.jobPeriodMs),
        info: this.jobInfo,
        disconnectAfterMs: opts.disconnectAfterMs ?? null,
      });
    } catch (e) {
      throw toPlatformError(e, 'write-failed');
    } finally {
      if (opts.disconnectAfterMs !== undefined) {
        this.#connected = false;
        this.#stopListening();
      }
    }
  }

  /** Rust-side wire trace (core TraceEvent shape). `reset` starts a new trace. */
  trace(reset = false): Promise<unknown[]> {
    return this.api.invoke<unknown[]>('ble_trace', { reset });
  }

  onNotify(cb: (data: Uint8Array) => void): () => void {
    this.#notify.add(cb);
    return () => this.#notify.delete(cb);
  }

  onDisconnect(cb: () => void): () => void {
    this.#dropped.add(cb);
    return () => this.#dropped.delete(cb);
  }

  #stopListening(): void {
    for (const off of this.#unlisten) off();
    this.#unlisten = [];
  }
}

/** Printer discovery and transports on Tauri: the app scans itself (like Android), no browser chooser. */
export class TauriBlePrinters implements PrinterPlatform {
  readonly discovery = 'scan' as const;

  constructor(
    private readonly api: TauriApi,
    private readonly known: KnownDevices,
  ) {}

  async availability(): Promise<BluetoothAvailability> {
    try {
      return await this.api.invoke<BluetoothAvailability>('ble_availability');
    } catch {
      return 'unsupported';
    }
  }

  onAvailabilityChange(): () => void {
    // btleplug reports adapter state on demand only; the store re-checks availability before each connect.
    return () => {};
  }

  requestPermission(): Promise<BluetoothAvailability> {
    // Windows asks no runtime permission for BLE.
    return this.availability();
  }

  scan(opts: { timeoutMs?: number; onFound: (d: PrinterDevice) => void }): ScanHandle {
    const seen = new Map<string, PrinterDevice>();
    let finish!: () => void;
    const done = new Promise<void>((resolve) => (finish = resolve));
    let ended = false;
    const offs: Array<() => void> = [];
    const end = () => {
      if (ended) return;
      ended = true;
      for (const off of offs) off();
      finish();
    };
    void (async () => {
      offs.push(
        await this.api.listen<Found>('ble://found', (f) => {
          if (ended) return;
          const prev = seen.get(f.id);
          const device: PrinterDevice = { id: f.id, name: f.name, ...(f.rssi === null ? {} : { rssi: f.rssi }) };
          if (prev && prev.name === device.name && prev.rssi === device.rssi) return;
          seen.set(f.id, device);
          opts.onFound(device);
        }),
        await this.api.listen<null>('ble://scan-done', end),
      );
      if (ended) {
        for (const off of offs) off();
        return;
      }
      await this.api.invoke('ble_scan_start', { timeoutMs: opts.timeoutMs ?? DEFAULT_SCAN_MS }).catch(end);
    })();
    return {
      stop: () => {
        if (ended) return;
        void this.api.invoke('ble_scan_stop').catch(() => undefined);
        end();
      },
      done,
    };
  }

  async knownDevices(): Promise<PrinterDevice[]> {
    return this.known.list();
  }

  async forget(deviceId: string): Promise<void> {
    this.known.forget(deviceId);
  }

  async openTransport(device: PrinterDevice): Promise<TauriBleTransport> {
    return new TauriBleTransport(this.api, device, (info) => this.known.remember({ id: info.id, name: info.name }));
  }
}
