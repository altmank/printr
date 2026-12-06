import { describe, expect, it } from 'vitest';
import { TauriBlePrinters, TauriBleTransport, toPlatformError, type TauriApi } from './ble-tauri.ts';
import { KnownDevices } from './known-devices.ts';

/** Fake Tauri: records invokes, lets tests emit events. */
function fakeTauri(handlers: Record<string, (args?: Record<string, unknown>) => unknown> = {}) {
  const calls: Array<{ cmd: string; args?: Record<string, unknown> }> = [];
  const listeners = new Map<string, Set<(p: unknown) => void>>();
  const api: TauriApi = {
    async invoke<T>(cmd: string, args?: Record<string, unknown>) {
      calls.push({ cmd, args });
      const h = handlers[cmd];
      return (h ? await h(args) : undefined) as T;
    },
    async listen<T>(event: string, cb: (p: T) => void) {
      const set = listeners.get(event) ?? new Set();
      listeners.set(event, set);
      set.add(cb as (p: unknown) => void);
      return () => set.delete(cb as (p: unknown) => void);
    },
  };
  const emit = (event: string, payload: unknown) => listeners.get(event)?.forEach((cb) => cb(payload));
  const listening = (event: string) => listeners.get(event)?.size ?? 0;
  return { api, calls, emit, listening };
}

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};
const device = { id: 'cd:ac:b0:c5:33:ef', name: 'P1L-200352(BLE)' };

describe('TauriBleTransport', () => {
  it('connects, exposes MTU − 3, writes chunks as byte arrays, and remembers the printer', async () => {
    const t = fakeTauri({ ble_connect: () => ({ id: device.id, name: device.name, mtu: 248 }) });
    const known = new KnownDevices(memory());
    const printers = new TauriBlePrinters(t.api, known);
    const tr = await printers.openTransport(device);
    expect(tr.maxChunk).toBe(20);
    await expect(tr.connect()).resolves.toEqual(device);
    expect(tr.maxChunk).toBe(245);
    expect(tr.connected).toBe(true);
    await tr.write(new Uint8Array([1, 2, 3]));
    expect(t.calls.find((c) => c.cmd === 'ble_write')?.args).toEqual({ data: [1, 2, 3] });
    await expect(tr.write(new Uint8Array(246))).rejects.toMatchObject({ code: 'write-failed' });
    expect(await printers.knownDevices()).toEqual([expect.objectContaining({ id: device.id })]);
  });

  it('forwards ae02 notifications and reports a dropped link, but not an explicit disconnect', async () => {
    const t = fakeTauri({ ble_connect: () => ({ ...device, mtu: 248 }) });
    const tr = new TauriBleTransport(t.api, device);
    const frames: number[][] = [];
    let drops = 0;
    tr.onNotify((d) => frames.push([...d]));
    tr.onDisconnect(() => drops++);
    await tr.connect();
    t.emit('ble://notify', [0x3a, 8, 0x94, 0, 0x64, 0x3c, 0, 0x0a]);
    expect(frames).toEqual([[0x3a, 8, 0x94, 0, 0x64, 0x3c, 0, 0x0a]]);
    t.emit('ble://disconnected', 'someone-else');
    expect(drops).toBe(0);
    t.emit('ble://disconnected', device.id);
    expect(drops).toBe(1);
    expect(tr.connected).toBe(false);
    expect(t.listening('ble://notify')).toBe(0);

    await tr.connect();
    await tr.disconnect();
    expect(drops).toBe(1);
    expect(t.calls.filter((c) => c.cmd === 'ble_disconnect')).toHaveLength(1);
  });

  it('maps Rust error codes to PlatformError', async () => {
    const t = fakeTauri({
      ble_connect: () => {
        throw 'device-not-found: cd:ac not seen in 15 s';
      },
    });
    const tr = new TauriBleTransport(t.api, device);
    await expect(tr.connect()).rejects.toMatchObject({ code: 'device-not-found', message: 'cd:ac not seen in 15 s' });
    expect(t.listening('ble://notify')).toBe(0);
    expect(toPlatformError('garbled', 'write-failed').code).toBe('write-failed');
  });

  it('writeJob hands the whole schedule to Rust', async () => {
    const t = fakeTauri({ ble_connect: () => ({ ...device, mtu: 248 }) });
    const tr = new TauriBleTransport(t.api, device);
    await tr.connect();
    await tr.writeJob([new Uint8Array([1]), new Uint8Array([2, 3])], { disconnectAfterMs: 2500 });
    expect(t.calls.at(-1)).toEqual({
      cmd: 'ble_write_job',
      args: { packets: [[1], [2, 3]], maxChunk: 245, gapMs: 12, at: [0, 23], info: null, disconnectAfterMs: 2500 },
    });
    expect(tr.connected).toBe(false);
  });

  it('writeJob: default cadence is one chunk every jobPeriodMs per chunk (packets chunked separately); an explicit at passes through', async () => {
    const t = fakeTauri({ ble_connect: () => ({ ...device, mtu: 23 }) }); // maxChunk 20
    const tr = new TauriBleTransport(t.api, device);
    await tr.connect();
    await tr.writeJob([new Uint8Array(8), new Uint8Array(41)]);
    expect((t.calls.at(-1)!.args as { at: number[] }).at).toEqual([0, 23, 46, 69]);
    await tr.writeJob([new Uint8Array(8)], { at: [0] });
    expect((t.calls.at(-1)!.args as { at: number[] }).at).toEqual([0]);
  });
});

describe('TauriBlePrinters.scan', () => {
  it('lists P1L sightings once per change and ends on scan-done', async () => {
    const t = fakeTauri();
    const printers = new TauriBlePrinters(t.api, new KnownDevices(memory()));
    const found: unknown[] = [];
    const scan = printers.scan({ timeoutMs: 5000, onFound: (d) => found.push(d) });
    await new Promise((r) => setTimeout(r, 0));
    expect(t.calls.at(-1)).toEqual({ cmd: 'ble_scan_start', args: { timeoutMs: 5000 } });
    t.emit('ble://found', { ...device, rssi: -60 });
    t.emit('ble://found', { ...device, rssi: -60 });
    t.emit('ble://found', { ...device, rssi: -55 });
    t.emit('ble://scan-done', null);
    await scan.done;
    expect(found).toEqual([
      { ...device, rssi: -60 },
      { ...device, rssi: -55 },
    ]);
    expect(t.listening('ble://found')).toBe(0);
  });
});
