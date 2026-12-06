import type { ScanResult } from '@capacitor-community/bluetooth-le';
import { P1L_BLE } from '@p1l/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CapacitorBlePrinters, CapacitorBleTransport, type BleApi } from './ble-capacitor.ts';
import { KnownDevices, type KeyValueStore } from './known-devices.ts';
import { PlatformError, type PrinterDevice } from './types.ts';

/** Records every plugin call; lets a test push notifications, drop the link, or feed scan results. */
class RecordingBle implements BleApi {
  calls: string[] = [];
  writes: { at: number; bytes: number[] }[] = [];
  mtu = 247;
  enabled = true;
  initError: Error | null = null;
  notify: ((v: DataView) => void) | null = null;
  drop: (() => void) | null = null;
  scanCb: ((r: ScanResult) => void) | null = null;

  async initialize(o?: { androidNeverForLocation?: boolean }) {
    this.calls.push(`initialize neverForLocation=${o?.androidNeverForLocation}`);
    if (this.initError) throw this.initError;
  }
  async isEnabled() {
    return this.enabled;
  }
  async startEnabledNotifications() {}
  async openAppSettings() {}
  async requestLEScan(o: object, cb: (r: ScanResult) => void) {
    this.calls.push(`scan ${JSON.stringify(o)}`);
    this.scanCb = cb;
  }
  async stopLEScan() {
    this.calls.push('stopScan');
  }
  async connect(id: string, onDisconnect?: (id: string) => void) {
    this.calls.push(`connect ${id}`);
    this.drop = () => onDisconnect?.(id);
  }
  async disconnect(id: string) {
    this.calls.push(`disconnect ${id}`);
    this.drop?.();
  }
  async getMtu() {
    return this.mtu;
  }
  async requestConnectionPriority(_id: string, p: number) {
    this.calls.push(`priority ${p}`);
  }
  async writeWithoutResponse(_id: string, service: string, char: string, v: DataView) {
    expect([service, char]).toEqual([P1L_BLE.service, P1L_BLE.writeChar]);
    this.writes.push({ at: Date.now(), bytes: [...new Uint8Array(v.buffer, v.byteOffset, v.byteLength)] });
  }
  async startNotifications(_id: string, service: string, char: string, cb: (v: DataView) => void) {
    this.calls.push(`notify ${service === P1L_BLE.service && char === P1L_BLE.notifyChar ? 'ae02' : char}`);
    this.notify = cb;
  }
  async stopNotifications() {
    this.calls.push('stopNotify');
  }
}

const memoryStore = (): KeyValueStore => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
};

const printer: PrinterDevice = { id: 'AA:BB:CC:DD:EE:FF', name: 'P1L-1234(BLE)' };

describe('CapacitorBleTransport', () => {
  let ble: RecordingBle;
  let t: CapacitorBleTransport;
  beforeEach(() => {
    ble = new RecordingBle();
    t = new CapacitorBleTransport(ble, printer);
  });

  it('connects, reads the MTU, asks for high priority and subscribes to ae02', async () => {
    expect(t.maxChunk).toBe(20);
    expect(await t.connect()).toEqual({ id: printer.id, name: printer.name });
    expect(ble.calls).toEqual([`connect ${printer.id}`, 'priority 1', 'notify ae02']);
    expect(t.connected).toBe(true);
    expect(t.maxChunk).toBe(244); // 247 − 3
    expect(t.chunkDelayMs).toBe(12);
    expect(t.kind).toBe('capacitor-ble');
  });

  it('writes the exact bytes it is given, including from a subarray view', async () => {
    await t.connect();
    const job = new Uint8Array([0xff, 0x3a, 0x5a, 0, 0, 0, 0, 0, 0x0a, 0xee]);
    await t.write(job.subarray(1, 9));
    expect(ble.writes.map((w) => w.bytes)).toEqual([[0x3a, 0x5a, 0, 0, 0, 0, 0, 0x0a]]);
  });

  it('rejects chunks over maxChunk and writes before connect', async () => {
    await expect(t.write(new Uint8Array(1))).rejects.toMatchObject({ code: 'disconnected' });
    ble.mtu = 23;
    await t.connect();
    await t.write(new Uint8Array(20));
    await expect(t.write(new Uint8Array(21))).rejects.toBeInstanceOf(PlatformError);
  });

  it('delivers ae02 notifications as copies', async () => {
    await t.connect();
    const got: number[][] = [];
    const off = t.onNotify((d) => got.push([...d]));
    const frame = new Uint8Array([0, 0x3a, 0x00, 0x08, 0, 0x64, 0, 0, 0x0a]);
    ble.notify?.(new DataView(frame.buffer, 1, 8));
    off();
    ble.notify?.(new DataView(frame.buffer, 1, 8));
    expect(got).toEqual([[0x3a, 0x00, 0x08, 0, 0x64, 0, 0, 0x0a]]);
  });

  it('reconnects cleanly after disconnect(): one link per job works', async () => {
    const got: number[][] = [];
    t.onNotify((d) => got.push([...d]));
    for (let job = 0; job < 3; job++) {
      await t.connect();
      await t.write(new Uint8Array([job]));
      ble.notify?.(new DataView(new Uint8Array([0x3a, job]).buffer));
      await t.disconnect();
      expect(t.connected).toBe(false);
    }
    expect(got).toEqual([[0x3a, 0], [0x3a, 1], [0x3a, 2]]);
    await expect(t.write(new Uint8Array(1))).rejects.toMatchObject({ code: 'disconnected' });
  });

  it('fires onDisconnect when the link drops, but not on disconnect()', async () => {
    const dropped = vi.fn();
    t.onDisconnect(dropped);
    await t.connect();
    await t.disconnect();
    expect(dropped).not.toHaveBeenCalled();
    expect(ble.calls.slice(-2)).toEqual(['stopNotify', `disconnect ${printer.id}`]);

    await t.connect();
    ble.drop?.();
    expect(dropped).toHaveBeenCalledOnce();
    expect(t.connected).toBe(false);
  });

  it('maps a failed connect to PlatformError(connect-failed)', async () => {
    ble.connect = async () => {
      throw new Error('Connection timeout.');
    };
    await expect(t.connect()).rejects.toMatchObject({ code: 'connect-failed' });
  });

  it('disconnects again if setup after connect fails', async () => {
    ble.startNotifications = async () => {
      throw new Error('Characteristic not found.');
    };
    await expect(t.connect()).rejects.toMatchObject({ code: 'connect-failed' });
    expect(ble.calls.at(-1)).toBe(`disconnect ${printer.id}`);
    expect(t.connected).toBe(false);
  });

  it('streams a whole job in maxChunk pieces unchanged (recording path)', async () => {
    ble.mtu = 185;
    await t.connect();
    const job = Uint8Array.from({ length: 11_536 }, (_, i) => (i * 31) & 0xff); // 8 + 8 + 48×240
    for (let i = 0; i < job.length; i += t.maxChunk) await t.write(job.subarray(i, i + t.maxChunk));
    expect(ble.writes.every((w) => w.bytes.length <= 182)).toBe(true);
    expect(ble.writes).toHaveLength(Math.ceil(job.length / 182));
    expect(ble.writes.flatMap((w) => w.bytes)).toEqual([...job]);
  });
});

describe('CapacitorBlePrinters', () => {
  let ble: RecordingBle;
  let known: KnownDevices;
  let printers: CapacitorBlePrinters;
  beforeEach(() => {
    vi.useFakeTimers();
    ble = new RecordingBle();
    known = new KnownDevices(memoryStore());
    printers = new CapacitorBlePrinters(ble, known);
  });
  afterEach(() => vi.useRealTimers());

  it('does not prompt on startup until permission was granted once', async () => {
    expect(await printers.availability()).toBe('unauthorized');
    expect(ble.calls).toEqual([]);
    expect(await printers.requestPermission()).toBe('ready');
    expect(ble.calls).toEqual(['initialize neverForLocation=true']);
    expect(known.permissionGranted).toBe(true);
    // A fresh app start re-initializes silently.
    expect(await new CapacitorBlePrinters(ble, known).availability()).toBe('ready');
  });

  it('reports denied permission and Bluetooth off', async () => {
    ble.initError = new Error('Permission denied.');
    expect(await printers.requestPermission()).toBe('unauthorized');
    ble.initError = null;
    ble.enabled = false;
    expect(await printers.requestPermission()).toBe('off');
  });

  it('scans actively for P1L, merges duplicates, ignores decoys, stops on timeout', async () => {
    const found: PrinterDevice[] = [];
    const handle = printers.scan({ timeoutMs: 15_000, onFound: (d) => found.push(d) });
    await vi.advanceTimersByTimeAsync(0);
    expect(ble.calls[0]).toBe('scan {"namePrefix":"P1L","allowDuplicates":true,"scanMode":2}');
    const hit = (id: string, name: string | undefined, rssi: number) =>
      ble.scanCb?.({ device: { deviceId: id, name }, localName: name, rssi } as ScanResult);
    hit('AA', 'P1L-1234(BLE)', -60);
    hit('AA', 'P1L-1234(BLE)', -60); // duplicate, same rssi: dropped
    hit('AA', 'P1L-1234(BLE)', -55); // rssi changed: reported again
    hit('BB', 'Q30-SPEAKER', -40); // decoy
    hit('CC', undefined, -40);
    expect(found).toEqual([
      { id: 'AA', name: 'P1L-1234(BLE)', rssi: -60 },
      { id: 'AA', name: 'P1L-1234(BLE)', rssi: -55 },
    ]);
    await vi.advanceTimersByTimeAsync(15_000);
    await handle.done;
    expect(ble.calls.at(-1)).toBe('stopScan');
  });

  it('remembers a printer after it connects, last used first', async () => {
    await printers.requestPermission();
    const other: PrinterDevice = { id: '11:22', name: 'P1L-9999(BLE)' };
    await (await printers.openTransport(other)).connect();
    await (await printers.openTransport(printer)).connect();
    expect(await printers.knownDevices()).toEqual([printer, other]);
    await printers.forget(printer.id);
    expect(await printers.knownDevices()).toEqual([other]);
  });
});
