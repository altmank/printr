/**
 * Recording path for the Android print stack: core's Printer → CapacitorBleTransport → a fake BLE plugin.
 * Proves the exact bytes, chunk sizes and pacing that would hit ae01, without a phone or a label.
 */
import type { NativeJobRequest, NativeJobWriter } from './printr-ble-native.ts';
import { createBitmap1, encodeJob, P1L_BLE, Printer, setDot } from '@p1l/core';
import { describe, expect, it } from 'vitest';
import { CapacitorBleTransport, type BleApi } from './ble-capacitor.ts';

function recordingBle(mtu: number) {
  const writes: { at: number; bytes: Uint8Array }[] = [];
  const api: BleApi = {
    initialize: async () => {},
    isEnabled: async () => true,
    startEnabledNotifications: async () => {},
    openAppSettings: async () => {},
    requestLEScan: async () => {},
    stopLEScan: async () => {},
    connect: async () => {},
    disconnect: async () => {},
    getMtu: async () => mtu,
    startNotifications: async () => {},
    stopNotifications: async () => {},
    writeWithoutResponse: async (_id, service, char, v) => {
      expect([service, char]).toEqual([P1L_BLE.service, P1L_BLE.writeChar]);
      writes.push({ at: performance.now(), bytes: new Uint8Array(v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength)) });
    },
  };
  return { api, writes };
}

/** A 30x50 label (384×240) with diagonal stripes, so every row differs and nothing run-length-collapses. */
function stripes() {
  const bmp = createBitmap1(384, 240);
  for (let y = 0; y < bmp.height; y++) for (let x = 0; x < bmp.width; x++) if ((x + y) % 16 < 5) setDot(bmp, x, y, true);
  return bmp;
}

describe('Printer over CapacitorBleTransport (recording)', () => {
  it('sends the encoded job byte-for-byte in ≤ MTU−3 chunks, ≥ 12 ms apart', async () => {
    const { api, writes } = recordingBle(248); // what a real Android phone negotiated with the P1L
    const transport = new CapacitorBleTransport(api, { id: 'CD:AC:B0:C5:33:EF', name: 'P1L-200352(BLE)' });
    const printer = new Printer(transport, { noStatusGapMs: 10 });
    await printer.connect();
    expect(transport.maxChunk).toBe(245);

    const bmp = stripes();
    await printer.print(bmp);

    const expected = encodeJob(bmp);
    const sent = Uint8Array.from(writes.flatMap((w) => [...w.bytes]));
    const want = Uint8Array.from(expected.flatMap((p) => [...p]));
    expect(sent).toEqual(want);
    expect(writes.every((w) => w.bytes.length <= 245)).toBe(true);
    // Packets are never merged: the 8-byte job header and size header go out as their own writes.
    expect([...writes[0]!.bytes]).toEqual([...expected[0]!]);
    expect([...writes[1]!.bytes]).toEqual([...expected[1]!]);

    const gaps = writes.slice(1).map((w, i) => w.at - writes[i]!.at);
    // Timers may fire a hair early on Windows; 11 ms catches a missing delay without flaking.
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(11);
    console.info(
      `job ${want.length} B in ${writes.length} writes, max ${Math.max(...writes.map((w) => w.bytes.length))} B, ` +
        `gaps min ${Math.min(...gaps).toFixed(1)} ms, total ${(writes.at(-1)!.at - writes[0]!.at).toFixed(0)} ms`,
    );
  });

  it('hands the whole job to the native writer when there is one: same bytes, hex packets, maxChunk 245, gap 12', async () => {
    const { api, writes } = recordingBle(248);
    const calls: NativeJobRequest[] = [];
    const writer: NativeJobWriter = {
      async writeJob(req) {
        calls.push(req);
        return { writes: 1, sendMs: 1, trace: [] };
      },
    };
    const transport = new CapacitorBleTransport(api, { id: 'CD:AC:B0:C5:33:EF', name: 'P1L' }, () => {}, writer);
    const printer = new Printer(transport, { noStatusGapMs: 10, nativeJobs: true });
    await printer.connect();
    const bmp = stripes();
    await printer.print(bmp);

    expect(writes).toHaveLength(0); // nothing paced from JS
    expect(calls).toHaveLength(1);
    const req = calls[0]!;
    expect(req).toMatchObject({ deviceId: 'CD:AC:B0:C5:33:EF', maxChunk: 245, gapMs: 12 });
    expect(req.packets).toEqual(encodeJob(bmp).map((p) => Array.from(p, (x) => x.toString(16).padStart(2, '0')).join('')));
  });

  it('maps a native failure on a dropped link to disconnected', async () => {
    const { api } = recordingBle(248);
    const writer: NativeJobWriter = { writeJob: async () => Promise.reject(Object.assign(new Error('gone'), { code: 'disconnected' })) };
    const transport = new CapacitorBleTransport(api, { id: 'X', name: 'P1L' }, () => {}, writer);
    await transport.connect();
    await expect(transport.writeJob!([new Uint8Array([1])], { maxChunk: 245, gapMs: 12 })).rejects.toMatchObject({ code: 'disconnected' });
  });
});
