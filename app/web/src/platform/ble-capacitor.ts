/**
 * Android printing over native BLE (@capacitor-community/bluetooth-le).
 *
 * Wire facts (docs/protocol.md): service ae30, write ae01 (write-without-response), notify ae02. The plugin
 * requests MTU 512 while connecting; we read back what was negotiated and expose MTU − 3 as `maxChunk`.
 * Chunking and the 12 ms pacing are done by core's Printer; the transport writes exactly what it is given.
 * On Android each writeWithoutResponse resolves on onCharacteristicWrite, so writes are naturally flow-controlled.
 */
import {
  BleClient,
  ScanMode,
  type ScanResult,
} from '@capacitor-community/bluetooth-le';
import { P1L_BLE, type DeviceInfo, type Transport } from '@p1l/core';
import { KnownDevices } from './known-devices.ts';
import { toHex, type NativeJobResult, type NativeJobWriter } from './printr-ble-native.ts';
import {
  PlatformError,
  type JobPacing,
  type BluetoothAvailability,
  type PrinterDevice,
  type PrinterPlatform,
  type ScanHandle,
} from './types.ts';

/** The subset of BleClient we use. Lets tests record every call without a phone. */
export interface BleApi {
  initialize(options?: { androidNeverForLocation?: boolean }): Promise<void>;
  isEnabled(): Promise<boolean>;
  startEnabledNotifications(cb: (enabled: boolean) => void): Promise<void>;
  openAppSettings(): Promise<void>;
  requestLEScan(
    options: { namePrefix?: string; allowDuplicates?: boolean; scanMode?: ScanMode },
    cb: (r: ScanResult) => void,
  ): Promise<void>;
  stopLEScan(): Promise<void>;
  connect(deviceId: string, onDisconnect?: (deviceId: string) => void, options?: { timeout?: number }): Promise<void>;
  disconnect(deviceId: string): Promise<void>;
  getMtu(deviceId: string): Promise<number>;
  writeWithoutResponse(deviceId: string, service: string, characteristic: string, value: DataView): Promise<void>;
  startNotifications(deviceId: string, service: string, characteristic: string, cb: (v: DataView) => void): Promise<void>;
  stopNotifications(deviceId: string, service: string, characteristic: string): Promise<void>;
}

/** ATT header is 3 bytes; 23 is the BLE minimum MTU, used until a connection says otherwise. */
const ATT_OVERHEAD = 3;
const DEFAULT_MTU = 23;
const CONNECT_TIMEOUT_MS = 10_000;
const DEFAULT_SCAN_MS = 15_000;

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export class CapacitorBleTransport implements Transport {
  readonly kind = 'capacitor-ble';
  readonly chunkDelayMs: number = P1L_BLE.chunkDelayMs;
  #mtu = DEFAULT_MTU;
  #connected = false;
  /** True while disconnect() runs, so an intentional drop doesn't fire onDisconnect. */
  #closing = false;
  readonly #notify = new Set<(data: Uint8Array) => void>();
  readonly #dropped = new Set<() => void>();

  /**
   * Whole job in native code (Android: PrintrBlePlugin), so the 12 ms chunk gap holds when the screen dims or the
   * app is in the background. Present only when a native writer is given; core's Printer then uses it instead of
   * pacing write() calls from JS timers.
   */
  readonly writeJob?: (packets: readonly Uint8Array[], options: JobPacing & { maxChunk: number; gapMs: number }) => Promise<void>;
  /** Result of the last native job (writes, send time, per-chunk trace), for diagnostics. */
  lastJob: NativeJobResult | null = null;

  constructor(
    private readonly ble: BleApi,
    private readonly device: PrinterDevice,
    private readonly onConnected: (d: PrinterDevice) => void = () => {},
    jobWriter?: NativeJobWriter,
  ) {
    if (jobWriter) this.writeJob = (packets, options) => this.#writeJobNative(jobWriter, packets, options);
  }

  async #writeJobNative(
    writer: NativeJobWriter,
    packets: readonly Uint8Array[],
    { maxChunk, gapMs, at }: JobPacing & { maxChunk: number; gapMs: number },
  ): Promise<void> {
    if (!this.#connected) throw new PlatformError('disconnected', 'writeJob() before connect()');
    try {
      this.lastJob = await writer.writeJob({
        deviceId: this.device.id,
        service: P1L_BLE.service,
        characteristic: P1L_BLE.writeChar,
        packets: packets.map(toHex),
        maxChunk: Math.min(maxChunk, this.maxChunk),
        gapMs,
        ...(at !== undefined && { at: [...at] }),
      });
    } catch (e) {
      const code = (e as { code?: string }).code === 'disconnected' || !this.#connected ? 'disconnected' : 'write-failed';
      throw new PlatformError(code, `BLE job write failed: ${message(e)}`, { cause: e });
    }
  }

  /** MTU − 3 once connected; 20 before. Read it after connect(). */
  get maxChunk(): number {
    return this.#mtu - ATT_OVERHEAD;
  }

  get connected(): boolean {
    return this.#connected;
  }

  async connect(options?: { signal?: AbortSignal }): Promise<DeviceInfo> {
    const deviceId = this.device.id;
    options?.signal?.throwIfAborted();
    try {
      await this.ble.connect(deviceId, () => this.#onLinkLost(), { timeout: CONNECT_TIMEOUT_MS });
    } catch (e) {
      throw new PlatformError('connect-failed', `BLE connect to ${deviceId} failed: ${message(e)}`, { cause: e });
    }
    try {
      options?.signal?.throwIfAborted();
      this.#mtu = await this.ble.getMtu(deviceId);
      // No connection-priority request: the official app never makes one, and HIGH (a shorter interval) lets
      // Android's write-without-response flow control push data faster than the printer prints (overrun).
      await this.ble.startNotifications(deviceId, P1L_BLE.service, P1L_BLE.notifyChar, (v) => {
        const data = new Uint8Array(v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength));
        for (const cb of this.#notify) cb(data);
      });
    } catch (e) {
      await this.ble.disconnect(deviceId).catch(() => {});
      if (options?.signal?.aborted) throw e;
      throw new PlatformError('connect-failed', `BLE setup on ${deviceId} failed: ${message(e)}`, { cause: e });
    }
    this.#connected = true;
    this.onConnected(this.device);
    return { id: this.device.id, name: this.device.name };
  }

  async disconnect(): Promise<void> {
    if (!this.#connected) return;
    this.#closing = true;
    try {
      await this.ble.stopNotifications(this.device.id, P1L_BLE.service, P1L_BLE.notifyChar).catch(() => {});
      await this.ble.disconnect(this.device.id);
    } finally {
      this.#connected = false;
      this.#closing = false;
    }
  }

  async write(chunk: Uint8Array): Promise<void> {
    if (!this.#connected) throw new PlatformError('disconnected', 'write() before connect()');
    if (chunk.byteLength > this.maxChunk) {
      throw new PlatformError('write-failed', `chunk of ${chunk.byteLength} B exceeds maxChunk ${this.maxChunk}`);
    }
    try {
      await this.ble.writeWithoutResponse(
        this.device.id,
        P1L_BLE.service,
        P1L_BLE.writeChar,
        new DataView(chunk.buffer, chunk.byteOffset, chunk.byteLength),
      );
    } catch (e) {
      throw new PlatformError(this.#connected ? 'write-failed' : 'disconnected', `BLE write failed: ${message(e)}`, {
        cause: e,
      });
    }
  }

  onNotify(cb: (data: Uint8Array) => void): () => void {
    this.#notify.add(cb);
    return () => this.#notify.delete(cb);
  }

  onDisconnect(cb: () => void): () => void {
    this.#dropped.add(cb);
    return () => this.#dropped.delete(cb);
  }

  #onLinkLost(): void {
    const wasUp = this.#connected;
    this.#connected = false;
    if (this.#closing || !wasUp) return;
    for (const cb of this.#dropped) cb();
  }
}

const isP1L = (name: string | undefined): name is string => !!name?.startsWith(P1L_BLE.namePrefix);

/** `PrinterPlatform` for Android. Permissions: BLUETOOTH_SCAN (neverForLocation) + BLUETOOTH_CONNECT on API 31+. */
export class CapacitorBlePrinters implements PrinterPlatform {
  readonly discovery = 'scan' as const;
  #ready = false;
  #listening = false;
  readonly #changes = new Set<(a: BluetoothAvailability) => void>();
  #scanning: ScanHandle | null = null;

  constructor(
    private readonly ble: BleApi,
    private readonly known: KnownDevices,
    /** Native job streaming (Android app's PrintrBle plugin). Without it, core paces write() from JS. */
    private readonly jobWriter?: NativeJobWriter,
  ) {}

  /** Never prompts: only re-initializes silently if permission was granted before. */
  async availability(): Promise<BluetoothAvailability> {
    if (!this.#ready && !this.known.permissionGranted) return 'unauthorized';
    return this.#initialize();
  }

  onAvailabilityChange(cb: (a: BluetoothAvailability) => void): () => void {
    this.#changes.add(cb);
    return () => this.#changes.delete(cb);
  }

  /** Shows the system permission dialog when needed. */
  requestPermission(): Promise<BluetoothAvailability> {
    return this.#initialize();
  }

  openSettings(): Promise<void> {
    return this.ble.openAppSettings();
  }

  scan(opts: { timeoutMs?: number; onFound: (d: PrinterDevice) => void }): ScanHandle {
    this.#scanning?.stop();
    const seen = new Map<string, PrinterDevice>();
    let finish!: () => void;
    const done = new Promise<void>((resolve) => (finish = resolve));
    let timer: ReturnType<typeof setTimeout> | undefined;
    let ended = false;
    const end = () => {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      if (this.#scanning === handle) this.#scanning = null;
      this.ble.stopLEScan().catch(() => {}).finally(finish);
    };
    const handle: ScanHandle = { stop: end, done };
    this.#scanning = handle;

    const onResult = (r: ScanResult) => {
      const name = r.localName ?? r.device.name;
      if (!isP1L(name)) return;
      const prev = seen.get(r.device.deviceId);
      if (prev && prev.rssi === r.rssi && prev.name === name) return;
      const device: PrinterDevice = { id: r.device.deviceId, name, rssi: r.rssi };
      seen.set(device.id, device);
      opts.onFound(device);
    };
    // Active, low-latency scan with duplicates so rssi stays live (CLAUDE.md: passive or short scans miss the printer).
    this.ble
      .requestLEScan(
        { namePrefix: P1L_BLE.namePrefix, allowDuplicates: true, scanMode: ScanMode.SCAN_MODE_LOW_LATENCY },
        onResult,
      )
      .then(() => {
        if (!ended) timer = setTimeout(end, opts.timeoutMs ?? DEFAULT_SCAN_MS);
      })
      .catch(end);
    return handle;
  }

  async knownDevices(): Promise<PrinterDevice[]> {
    return this.known.list();
  }

  async forget(deviceId: string): Promise<void> {
    this.known.forget(deviceId);
  }

  async openTransport(device: PrinterDevice): Promise<CapacitorBleTransport> {
    if (!this.#ready && (await this.requestPermission()) !== 'ready') {
      throw new PlatformError('bluetooth-unavailable', 'Bluetooth is off or not permitted');
    }
    this.#scanning?.stop();
    return new CapacitorBleTransport(this.ble, device, (d) => this.known.remember(d), this.jobWriter);
  }

  async #initialize(): Promise<BluetoothAvailability> {
    if (!this.#ready) {
      try {
        await this.ble.initialize({ androidNeverForLocation: true });
      } catch (e) {
        // The plugin rejects with "Permission denied." when SCAN/CONNECT are refused.
        if (/permission/i.test(message(e))) {
          this.known.permissionGranted = false;
          return 'unauthorized';
        }
        return 'unsupported';
      }
      this.#ready = true;
      this.known.permissionGranted = true;
    }
    if (!this.#listening) {
      this.#listening = true;
      await this.ble
        .startEnabledNotifications((on) => this.#emit(on ? 'ready' : 'off'))
        .catch(() => (this.#listening = false));
    }
    const state: BluetoothAvailability = (await this.ble.isEnabled()) ? 'ready' : 'off';
    this.#emit(state);
    return state;
  }

  #emit(a: BluetoothAvailability): void {
    for (const cb of this.#changes) cb(a);
  }
}

/** The real plugin. BleClient matches `BleApi` structurally. */
export const nativeBle: BleApi = BleClient;
