/**
 * Web == Python on the wire: replays the job python/p1l printed and compares our Printer's write schedule with the
 * trace recorded from python/p1l's own send loop (ble.send_jobs, radio stubbed). See docs/print-debug.md.
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBitmap1, setDot, type Bitmap1 } from '../../src/bitmap.ts';
import { encodeJob, FEED_ROWS, HEAD_DOTS, ROW_BYTES } from '../../src/encode/encode.ts';
import { Printer } from '../../src/printer/printer.ts';
import { TracingTransport, writeSchedule, type Trace } from '../../src/transport/tracing.ts';
import { RecordingTransport } from './fake-transport.ts';

const fixture = (name: string): unknown => JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8'));
const job = (fixture('job-p1lok.json') as { packets: string[] }).packets.map((h) => Uint8Array.from(Buffer.from(h, 'hex')));
const python = fixture('python-p1lok-dry.trace.json') as Trace;

/** Inverse of encodeJob: rebuilds the image rows (feed rows dropped) from packet 3. */
function decodeJob(packets: Uint8Array[]): Bitmap1 {
  const data = packets[2]!;
  const rows: Uint8Array[] = [];
  for (let i = 0; i < data.length; ) {
    expect(data[i]).toBe(0x3c);
    const count = data[i + 1]! | (data[i + 2]! << 8);
    const lead = data[i + 3]!;
    const trail = data[i + 4]!;
    const width = lead === ROW_BYTES ? 0 : ROW_BYTES - lead - trail;
    const row = new Uint8Array(ROW_BYTES);
    row.set(data.subarray(i + 5, i + 5 + width), lead === ROW_BYTES ? 0 : lead);
    for (let k = 0; k < count; k++) rows.push(row);
    i += 5 + width;
  }
  const height = rows.length - FEED_ROWS;
  const bm = createBitmap1(HEAD_DOTS, height);
  rows.slice(0, height).forEach((row, y) => {
    for (let x = 0; x < HEAD_DOTS; x++) if ((row[x >> 3]! >> (7 - (x & 7))) & 1) setDot(bm, x, y, true);
  });
  return bm;
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('write schedule vs python/p1l', () => {
  it('the test job round-trips through encodeJob byte for byte', () => {
    expect(encodeJob(decodeJob(job))).toEqual(job);
  });

  it('matches python: same chunks, same bytes, ~12 ms pacing, release ~2.5 s after the last write', async () => {
    const tracer = new TracingTransport(new RecordingTransport(245, 12), () => Date.now());
    const printer = new Printer(tracer, { releaseAfterMs: 2500 });
    await printer.connect();
    const done = printer.print(decodeJob(job));
    await vi.advanceTimersByTimeAsync(10_000);
    await done;
    const web = writeSchedule(tracer.trace('web'));
    const py = writeSchedule(python);
    expect(web.sizes).toEqual(py.sizes);
    expect(web.hex).toBe(py.hex);
    // python sleeps 12 ms after every chunk; Windows rounds asyncio sleeps up (~15.6 ms timer), never down.
    for (const [i, g] of py.gaps.entries()) {
      expect(g).toBeGreaterThanOrEqual(12);
      expect(Math.abs(g - web.gaps[i]!)).toBeLessThanOrEqual(4);
    }
    expect(py.releaseMs).toBeGreaterThanOrEqual(2500);
    expect(Math.abs(py.releaseMs! - web.releaseMs!)).toBeLessThanOrEqual(100);
  });
});
