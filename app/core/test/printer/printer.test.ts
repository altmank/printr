import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBitmap1, setDot, type Bitmap1 } from '../../src/bitmap.ts';
import { encodeJob, HEAD_DOTS } from '../../src/encode/encode.ts';
import { Printer, PrinterError } from '../../src/printer/printer.ts';
import type { PrintProgress } from '../../src/printer/types.ts';
import { planJob } from '../../src/printer/pacing.ts';
import type { WriteJobOptions } from '../../src/transport/types.ts';
import { RecordingTransport } from './fake-transport.ts';

/** 40 distinct rows → 16 header bytes + a 2125-byte data packet (14 writes at maxChunk 180). */
function pattern(): Bitmap1 {
  const bm = createBitmap1(HEAD_DOTS, 40);
  for (let y = 0; y < 40; y++) {
    setDot(bm, 0, y, true);
    setDot(bm, 383, y, true);
    setDot(bm, 10 + y, y, true);
  }
  return bm;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** Expected write sizes: each packet split into maxChunk pieces. */
function chunkSizes(packets: Uint8Array[], max: number): number[] {
  return packets.flatMap((p) => Array.from({ length: Math.ceil(p.length / max) }, (_, i) => Math.min(max, p.length - i * max)));
}

/** Observe a promise without awaiting it (fake timers drive it). */
function track(p: Promise<void>): { done: boolean; error: unknown } {
  const r = { done: false, error: undefined as unknown };
  p.then(
    () => {
      r.done = true;
    },
    (e: unknown) => {
      r.error = e;
    },
  );
  return r;
}

function code(err: unknown): string | undefined {
  return err instanceof PrinterError ? err.code : undefined;
}

let t: RecordingTransport;
let printer: Printer;

beforeEach(async () => {
  vi.useFakeTimers();
  t = new RecordingTransport(180, 12);
  printer = new Printer(t);
  await printer.connect();
});

afterEach(() => {
  t.stopBusy(false);
  vi.useRealTimers();
});

describe('Printer sending', () => {
  it('sends exactly the encoded job, each packet chunked to maxChunk', async () => {
    const bm = pattern();
    const job = track(printer.print(bm));
    await vi.advanceTimersByTimeAsync(5000);
    expect(job.done).toBe(true);

    const packets = encodeJob(bm);
    expect(packets[2]!.length).toBe(2125);
    expect(t.writes.map((w) => w.bytes.length)).toEqual([8, 8, ...Array<number>(11).fill(180), 145]);
    expect(Buffer.from(t.bytes()).equals(Buffer.from(concat(packets)))).toBe(true);
  });

  it('paces chunks by chunkDelayMs', async () => {
    track(printer.print(pattern()));
    await vi.advanceTimersByTimeAsync(5000);
    const gaps = t.writes.slice(1).map((w, i) => w.at - t.writes[i]!.at);
    expect(gaps).toEqual(Array<number>(13).fill(12));
  });

  it('reads maxChunk and chunkDelayMs fresh at each print (MTU known only after connect)', async () => {
    t.maxChunk = 20;
    t.chunkDelayMs = 0;
    track(printer.print(pattern()));
    await vi.advanceTimersByTimeAsync(5000);
    expect(Math.max(...t.writes.map((w) => w.bytes.length))).toBe(20);

    t.writes.length = 0;
    t.maxChunk = 244;
    t.chunkDelayMs = 30;
    track(printer.print(pattern()));
    await vi.advanceTimersByTimeAsync(5000);
    expect(t.writes.map((w) => w.bytes.length)).toEqual(chunkSizes(encodeJob(pattern()), 244));
    expect(t.writes[1]!.at - t.writes[0]!.at).toBe(30);
  });

  it('reports progress: sending (monotonic) → printing → done', async () => {
    const seen: PrintProgress[] = [];
    track(printer.print(pattern(), { onProgress: (p) => seen.push(p) }));
    await vi.advanceTimersByTimeAsync(5000);
    const total = 16 + 2125;
    expect(seen[0]).toEqual({ phase: 'sending', sent: 0, total });
    expect(seen.at(-2)).toEqual({ phase: 'printing', sent: total, total });
    expect(seen.at(-1)).toEqual({ phase: 'done', sent: total, total });
    const sending = seen.filter((p) => p.phase === 'sending').map((p) => p.sent);
    expect(sending).toEqual([...sending].sort((a, b) => a - b));
    expect(sending.at(-1)).toBe(total);
  });
});

describe('Printer completion', () => {
  it('without status frames, finishes after the 1.5 s gap', async () => {
    const job = track(printer.print(pattern()));
    await vi.advanceTimersByTimeAsync(156); // 13 gaps × 12 ms: last chunk written
    expect(t.writes).toHaveLength(14);
    await vi.advanceTimersByTimeAsync(1490);
    expect(job.done).toBe(false);
    await vi.advanceTimersByTimeAsync(20);
    expect(job.done).toBe(true);
  });

  it('waits for busy → not-busy', async () => {
    t.onWrite = (_w, i) => {
      if (i === 5) t.startBusy(); // printer starts while data is still arriving
    };
    const job = track(printer.print(pattern()));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(job.done).toBe(false);
    expect(printer.status?.busy).toBe(true);
    t.stopBusy();
    await vi.advanceTimersByTimeAsync(0);
    expect(job.done).toBe(true);
  });

  it('finishes at once if the printer went busy and idle during the send', async () => {
    t.onWrite = (_w, i) => {
      if (i === 3) t.emitStatus(true);
      if (i === 10) t.emitStatus(false);
    };
    const job = track(printer.print(pattern()));
    await vi.advanceTimersByTimeAsync(157);
    expect(job.done).toBe(true);
  });

  it('waits for busy reported shortly after the send', async () => {
    const job = track(printer.print(pattern()));
    await vi.advanceTimersByTimeAsync(400);
    t.startBusy();
    await vi.advanceTimersByTimeAsync(5000);
    expect(job.done).toBe(false);
    t.stopBusy();
    await vi.advanceTimersByTimeAsync(0);
    expect(job.done).toBe(true);
  });

  it('treats status silence after busy as done (real P1L: no final idle frame)', async () => {
    // Trace from the first real print: busy at +0.43, +0.82, +1.22 s after the send, then nothing.
    t.onWrite = (_w, i) => {
      if (i === 13) t.startBusy();
    };
    const job = track(printer.print(pattern()));
    await vi.advanceTimersByTimeAsync(156 + 801); // last write, then busy frames at +0, +400, +800
    t.stopBusy(false);
    await vi.advanceTimersByTimeAsync(1490);
    expect(job.done).toBe(false);
    await vi.advanceTimersByTimeAsync(20);
    expect(job.done).toBe(true);
  });

  it('a stale busy status from the previous job does not delay the next', async () => {
    t.onWrite = (_w, i) => {
      if (i === 13) t.emitStatus(true); // one busy frame, never followed by idle
    };
    const first = track(printer.print(pattern()));
    await vi.advanceTimersByTimeAsync(156 + 1500);
    expect(first.done).toBe(true);
    expect(printer.status?.busy).toBe(true);
    t.onWrite = null;
    t.writes.length = 0;
    track(printer.print(pattern()));
    await vi.advanceTimersByTimeAsync(0);
    expect(t.writes.length).toBeGreaterThan(0);
  });

  it('times out when the printer stays busy', async () => {
    t.onWrite = (_w, i) => {
      if (i === 0) t.startBusy();
    };
    const job = track(printer.print(pattern(), { timeoutMs: 3000 }));
    await vi.advanceTimersByTimeAsync(156 + 2990);
    expect(job.error).toBeUndefined();
    await vi.advanceTimersByTimeAsync(20);
    expect(code(job.error)).toBe('timeout');
  });

  it('waits for a busy printer to go idle before sending', async () => {
    t.startBusy();
    track(printer.print(pattern()));
    await vi.advanceTimersByTimeAsync(1000);
    expect(t.writes).toHaveLength(0);
    t.stopBusy();
    await vi.advanceTimersByTimeAsync(0);
    expect(t.writes.length).toBeGreaterThan(0);
  });
});

describe('Printer errors', () => {
  it('rejects a bitmap of the wrong width without touching the transport', async () => {
    await expect(printer.print(createBitmap1(200, 10))).rejects.toMatchObject({ code: 'bad-bitmap' });
    expect(t.writes).toHaveLength(0);
  });

  it('rejects when not connected', async () => {
    await printer.disconnect();
    await expect(printer.print(pattern())).rejects.toMatchObject({ code: 'not-connected' });
    expect(printer.device).toBeNull();
  });

  it('aborts mid-send and stops writing', async () => {
    const ac = new AbortController();
    t.onWrite = (_w, i) => {
      if (i === 4) ac.abort();
    };
    const job = track(printer.print(pattern(), { signal: ac.signal }));
    await vi.advanceTimersByTimeAsync(5000);
    expect(code(job.error)).toBe('aborted');
    expect(t.writes).toHaveLength(5);
  });

  it('aborts while waiting for the printer to finish', async () => {
    const ac = new AbortController();
    t.onWrite = (_w, i) => {
      if (i === 0) t.startBusy();
    };
    const job = track(printer.print(pattern(), { signal: ac.signal }));
    await vi.advanceTimersByTimeAsync(1000);
    ac.abort();
    await vi.advanceTimersByTimeAsync(0);
    expect(code(job.error)).toBe('aborted');
  });

  it('fails with disconnected when the link drops mid-job', async () => {
    t.onWrite = (_w, i) => {
      if (i === 6) t.dropLink();
    };
    const job = track(printer.print(pattern()));
    await vi.advanceTimersByTimeAsync(5000);
    expect(code(job.error)).toBe('disconnected');
    expect(t.writes).toHaveLength(7);
  });

  it('fails with disconnected when the link drops while printing', async () => {
    t.onWrite = (_w, i) => {
      if (i === 0) t.startBusy();
    };
    const job = track(printer.print(pattern()));
    await vi.advanceTimersByTimeAsync(1000);
    t.dropLink();
    await vi.advanceTimersByTimeAsync(0);
    expect(code(job.error)).toBe('disconnected');
  });

  it('wraps write failures as transport errors, with the cause', async () => {
    const boom = new Error('GATT operation failed');
    t.onWrite = (_w, i) => {
      if (i === 2) throw boom;
    };
    const job = track(printer.print(pattern()));
    await vi.advanceTimersByTimeAsync(5000);
    expect(code(job.error)).toBe('transport');
    expect((job.error as PrinterError).cause).toBe(boom);
  });

  it('wraps connect failures', async () => {
    const failing = new RecordingTransport();
    failing.connect = () => Promise.reject(new Error('User cancelled the requestDevice() chooser.'));
    const p = new Printer(failing);
    await expect(p.connect()).rejects.toMatchObject({ code: 'transport' });
  });
});

describe('Printer queue', () => {
  it('runs concurrent prints one after another, in order', async () => {
    const a = createBitmap1(HEAD_DOTS, 2);
    const b = createBitmap1(HEAD_DOTS, 3);
    const jobA = track(printer.print(a));
    const jobB = track(printer.print(b));
    await vi.advanceTimersByTimeAsync(100);
    expect(t.writes).toHaveLength(3); // only job A on the wire; B waits for A's completion gap
    await vi.advanceTimersByTimeAsync(1500);
    expect(jobA.done).toBe(true);
    expect(jobB.done).toBe(false);
    await vi.advanceTimersByTimeAsync(2000);
    expect(jobB.done).toBe(true);
    expect(Buffer.from(t.bytes()).equals(Buffer.from(concat([...encodeJob(a), ...encodeJob(b)])))).toBe(true);
  });

  it('a failed job does not block the next', async () => {
    t.onWrite = (_w, i) => {
      if (i === 0) throw new Error('flaky');
    };
    const first = track(printer.print(pattern()));
    const second = track(printer.print(createBitmap1(HEAD_DOTS, 1)));
    await vi.advanceTimersByTimeAsync(5000);
    expect(code(first.error)).toBe('transport');
    expect(second.done).toBe(true);
  });

  it('a queued job aborted before its turn rejects at once and never writes', async () => {
    const ac = new AbortController();
    track(printer.print(pattern()));
    const queued = track(printer.print(pattern(), { signal: ac.signal }));
    await vi.advanceTimersByTimeAsync(50);
    ac.abort();
    await vi.advanceTimersByTimeAsync(0);
    expect(code(queued.error)).toBe('aborted');
    await vi.advanceTimersByTimeAsync(5000);
    expect(t.writes).toHaveLength(14); // only the first job
  });
});

describe('Printer status', () => {
  it('exposes the latest status and notifies subscribers', () => {
    const seen: (boolean | undefined)[] = [];
    const off = printer.onStatus((s) => seen.push(s.busy));
    expect(printer.status).toBeNull();
    t.emitStatus(true, 0x39);
    t.emitStatus(false);
    off();
    t.emitStatus(true);
    expect(seen).toEqual([true, false]);
    expect(printer.status).toMatchObject({ raw: '3a0894003c3c000a', busy: true, level: 0x3c });
  });
});

describe('Printer release policy (python/p1l timing)', () => {
  let pt: RecordingTransport;
  let pp: Printer;

  beforeEach(async () => {
    pt = new RecordingTransport(245, 12);
    pp = new Printer(pt, { releaseAfterMs: 2500 });
    await pp.connect();
  });

  it('sends 245-byte chunks like python on MTU 248, then disconnects 2.5 s after the last write', async () => {
    const job = track(pp.print(pattern()));
    await vi.advanceTimersByTimeAsync(1000);
    expect(pt.writes.map((w) => w.bytes.length)).toEqual(chunkSizes(encodeJob(pattern()), 245));
    expect(pt.writes.map((w) => w.bytes.length)).toEqual([8, 8, ...Array<number>(8).fill(245), 165]);
    const last = pt.writes.at(-1)!.at;
    await vi.advanceTimersByTimeAsync(last + 2499 - Date.now());
    expect(pt.connected).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(pt.connected).toBe(false);
    expect(pt.disconnects).toBe(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(job.done).toBe(true);
  });

  it('reconnects to the same device for the next print, without a picker', async () => {
    const phases: string[] = [];
    track(pp.print(pattern()));
    await vi.advanceTimersByTimeAsync(4000);
    expect(pt.connected).toBe(false);
    const second = track(pp.print(pattern(), { onProgress: (p) => phases.push(p.phase) }));
    await vi.advanceTimersByTimeAsync(4000);
    expect(second.done).toBe(true);
    expect(pt.connects).toBe(2);
    expect(phases[0]).toBe('connecting');
    expect(pp.device?.name).toBe('P1L-TEST(BLE)');
  });

  it('an explicit disconnect cancels the release and disables reconnecting', async () => {
    track(pp.print(pattern()));
    await vi.advanceTimersByTimeAsync(500);
    await pp.disconnect();
    await vi.advanceTimersByTimeAsync(5000);
    expect(pt.disconnects).toBe(1);
    await expect(pp.print(pattern())).rejects.toMatchObject({ code: 'not-connected' });
    expect(pt.connects).toBe(1);
  });

  it('a link that dropped by itself is not silently reconnected', async () => {
    pt.dropLink();
    await expect(pp.print(pattern())).rejects.toMatchObject({ code: 'not-connected' });
  });

  it('stays connected by default', async () => {
    track(printer.print(pattern()));
    await vi.advanceTimersByTimeAsync(30_000);
    expect(t.connected).toBe(true);
  });
});

describe('Printer release waits for the printer', () => {
  it('does not disconnect while busy frames are still arriving past releaseAfterMs', async () => {
    const pt = new RecordingTransport(245, 12);
    const pp = new Printer(pt, { releaseAfterMs: 2500 });
    await pp.connect();
    const job = track(pp.print(pattern()));
    await vi.advanceTimersByTimeAsync(200);
    pt.startBusy();
    for (let i = 0; i < 10; i++) {
      await vi.advanceTimersByTimeAsync(400);
      pt.startBusy();
    }
    expect(pt.connected).toBe(true);
    pt.stopBusy(false);
    await vi.advanceTimersByTimeAsync(1600);
    expect(job.done).toBe(true);
    expect(pt.connected).toBe(false);
    expect(pt.disconnects).toBe(1);
  });
});

describe('Printer native job writes (transport.writeJob)', () => {
  it('is off by default: chunks are written and paced from JS even if the transport has writeJob', async () => {
    let jobs = 0;
    const native = Object.assign(new RecordingTransport(245, 12), { async writeJob() { jobs++; } });
    const p = new Printer(native);
    await p.connect();
    const job = p.print(pattern());
    await vi.advanceTimersByTimeAsync(2000);
    await job;
    expect(jobs).toBe(0);
    expect(concat(native.writes.map((w) => w.bytes))).toEqual(concat(encodeJob(pattern())));
  });

  it('hands the whole encoded job to writeJob once, with its planJob schedule, and never calls write', async () => {
    const calls: { packets: Uint8Array[]; options: WriteJobOptions }[] = [];
    const native = Object.assign(new RecordingTransport(245, 12), {
      async writeJob(packets: readonly Uint8Array[], options: WriteJobOptions) {
        calls.push({ packets: packets.map((p) => p.slice()), options });
      },
    });
    const p = new Printer(native, { nativeJobs: true });
    await p.connect();
    const progress: PrintProgress[] = [];
    const job = p.print(pattern(), { onProgress: (x) => progress.push(x) });
    await vi.advanceTimersByTimeAsync(2000);
    await job;
    expect(native.writes).toHaveLength(0);
    expect(calls).toHaveLength(1);
    expect(concat(calls[0]!.packets)).toEqual(concat(encodeJob(pattern())));
    const at = planJob(encodeJob(pattern()), 245).map((c) => c.at);
    expect(calls[0]!.options).toEqual({ maxChunk: 245, gapMs: 12, at });
    expect(at.length).toBeGreaterThan(3);
    const sending = progress.filter((x) => x.phase === 'sending');
    expect(sending.at(-1)!.sent).toBe(sending.at(-1)!.total);
    expect(progress.at(-1)!.phase).toBe('done');
  });

  it('wraps writeJob failures as transport errors', async () => {
    const native = Object.assign(new RecordingTransport(245, 12), {
      async writeJob() {
        throw new Error('gatt write failed');
      },
    });
    const p = new Printer(native, { nativeJobs: true });
    await p.connect();
    await expect(p.print(pattern())).rejects.toMatchObject({ code: 'transport' });
  });
});
