import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBitmap1, setDot } from '../../src/bitmap.ts';
import { encodeJob, HEAD_DOTS } from '../../src/encode/encode.ts';
import { Printer } from '../../src/printer/printer.ts';
import { TracingTransport, writeSchedule } from '../../src/transport/tracing.ts';
import { RecordingTransport } from './fake-transport.ts';

function label() {
  const bm = createBitmap1(HEAD_DOTS, 240);
  for (let y = 9; y < 231; y++) {
    setDot(bm, 9, y, true);
    setDot(bm, 374, y, true);
    if (y % 7 === 0) for (let x = 100 + (y % 50); x < 300; x += 3) setDot(bm, x, y, true);
  }
  return bm;
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('TracingTransport', () => {
  it('records writes, status and our disconnect, and passes everything through', async () => {
    const inner = new RecordingTransport(245, 12);
    const t = new TracingTransport(inner, () => Date.now());
    const printer = new Printer(t, { releaseAfterMs: 2500 });
    await printer.connect();
    const job = printer.print(label());
    await vi.advanceTimersByTimeAsync(10_000);
    await job;
    const s = writeSchedule(t.trace('test'));
    const packets = encodeJob(label());
    expect(s.hex).toBe(packets.map((p) => Buffer.from(p).toString('hex')).join(''));
    expect(inner.writes.map((w) => w.bytes.length)).toEqual(s.sizes);
    expect(s.gaps.every((g) => g === 12)).toBe(true);
    expect(s.releaseMs).toBe(2500);
    expect(t.kind).toBe('recording+trace');
  });

  it('marks a dropped link as by: link', async () => {
    const inner = new RecordingTransport(245, 12);
    const t = new TracingTransport(inner, () => Date.now());
    await t.connect();
    await t.write(new Uint8Array([1, 2]));
    inner.dropLink();
    expect(t.trace('x').events.at(-1)).toMatchObject({ kind: 'disconnect', by: 'link' });
  });
});
