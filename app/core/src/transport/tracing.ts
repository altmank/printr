import type { DeviceInfo, Transport } from './types.ts';

/**
 * One event on the wire, timed in ms from the trace origin (the first write start, or `reset()`).
 * The same shape is written by `python/tools`-style tracers, so web and Python sessions can be diffed.
 */
export type TraceEvent =
  | { readonly kind: 'write'; readonly start: number; readonly end: number; readonly len: number; readonly hex: string }
  | { readonly kind: 'status'; readonly t: number; readonly raw: string }
  | { readonly kind: 'connect'; readonly t: number }
  | { readonly kind: 'disconnect'; readonly t: number; readonly by: 'us' | 'link' };

export interface Trace {
  readonly source: string;
  readonly maxChunk: number;
  readonly chunkDelayMs: number;
  readonly events: readonly TraceEvent[];
}

const hex = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

/**
 * Wraps a Transport and records every write (start/end time, size, bytes), status frame and connect/disconnect.
 * Behaviour is unchanged: calls pass straight through. `now` is injectable for tests (default performance.now).
 */
export class TracingTransport implements Transport {
  readonly kind: string;
  readonly #inner: Transport;
  readonly #now: () => number;
  #origin: number | undefined;
  #events: TraceEvent[] = [];
  /**
   * Present when the inner transport writes jobs natively. Passed straight through: its chunks never reach JS, so
   * they are not in this trace; take the native side's own trace (the Tauri `ble_trace`) for timing.
   */
  readonly writeJob?: Transport['writeJob'];

  constructor(inner: Transport, now: () => number = () => performance.now()) {
    this.#inner = inner;
    this.#now = now;
    this.kind = `${inner.kind}+trace`;
    if (inner.writeJob) {
      const job = inner.writeJob.bind(inner);
      this.writeJob = (packets, options) => {
        this.#origin ??= this.#now();
        return job(packets, options);
      };
    }
    inner.onNotify((d) => this.#events.push({ kind: 'status', t: this.#t(), raw: hex(d) }));
    inner.onDisconnect(() => this.#events.push({ kind: 'disconnect', t: this.#t(), by: 'link' }));
  }

  get maxChunk(): number {
    return this.#inner.maxChunk;
  }
  get chunkDelayMs(): number {
    return this.#inner.chunkDelayMs;
  }
  get connected(): boolean {
    return this.#inner.connected;
  }

  async connect(options?: { signal?: AbortSignal }): Promise<DeviceInfo> {
    const info = await this.#inner.connect(options);
    this.#events.push({ kind: 'connect', t: this.#t() });
    return info;
  }

  async disconnect(): Promise<void> {
    const t = this.#t();
    await this.#inner.disconnect();
    this.#events.push({ kind: 'disconnect', t, by: 'us' });
  }

  async write(chunk: Uint8Array): Promise<void> {
    if (this.#origin === undefined) this.#origin = this.#now();
    const start = this.#t();
    await this.#inner.write(chunk);
    this.#events.push({ kind: 'write', start, end: this.#t(), len: chunk.length, hex: hex(chunk) });
  }

  onNotify(cb: (data: Uint8Array) => void): () => void {
    return this.#inner.onNotify(cb);
  }

  onDisconnect(cb: () => void): () => void {
    return this.#inner.onDisconnect(cb);
  }

  /** Start a fresh trace; the next write becomes t = 0. */
  reset(): void {
    this.#origin = undefined;
    this.#events = [];
  }

  trace(source: string): Trace {
    return { source, maxChunk: this.maxChunk, chunkDelayMs: this.chunkDelayMs, events: [...this.#events] };
  }

  #t(): number {
    if (this.#origin === undefined) return 0;
    return Math.round((this.#now() - this.#origin) * 10) / 10;
  }
}

/** The write schedule of a trace, for comparing sessions: sizes and start-to-start gaps. */
export interface WriteSchedule {
  readonly sizes: readonly number[];
  /** Start of write i − start of write i−1, ms (length = writes − 1). */
  readonly gaps: readonly number[];
  /** First write start → last write end, ms. */
  readonly sendMs: number;
  /** Bytes, concatenated in order, hex. */
  readonly hex: string;
  /** Last write end → our disconnect, ms; undefined if we never disconnected. */
  readonly releaseMs: number | undefined;
}

export function writeSchedule(trace: Trace): WriteSchedule {
  const writes = trace.events.filter((e) => e.kind === 'write');
  const last = writes.at(-1);
  const ours = trace.events.find((e) => e.kind === 'disconnect' && e.by === 'us' && last && e.t >= last.end);
  return {
    sizes: writes.map((w) => w.len),
    gaps: writes.slice(1).map((w, i) => Math.round((w.start - writes[i]!.start) * 10) / 10),
    sendMs: last ? last.end - writes[0]!.start : 0,
    hex: writes.map((w) => w.hex).join(''),
    releaseMs: ours && ours.kind === 'disconnect' && last ? Math.round((ours.t - last.end) * 10) / 10 : undefined,
  };
}

/**
 * How far a session may stray from the reference and still count as "the same schedule". Defaults are the envelope
 * python/p1l showed on its real, fully-feeding print (test/printer/fixtures/python-p1lok-real.trace.json): gaps of
 * 4.8–25.6 ms around a nominal 12 ms sleep, 131 ms total send, disconnect 2.5 s after the last write.
 */
export interface ScheduleTolerance {
  readonly minGapMs: number;
  readonly maxGapMs: number;
  /** Allowed total send time, as a factor range of the reference's. */
  readonly sendFactor: readonly [number, number];
  /**
   * Allowed |release − reference release| in ms; both must disconnect, or both stay connected. `Infinity` = don't
   * check the release (staying connected feeds properly).
   */
  readonly releaseMs: number;
}

export const PYTHON_ENVELOPE: ScheduleTolerance = {
  minGapMs: 4,
  maxGapMs: 30,
  sendFactor: [0.6, 1.6],
  releaseMs: Number.POSITIVE_INFINITY,
};

/** PYTHON_ENVELOPE plus python's exact release (disconnect 2.5 s ± 0.3 s after the last write). */
export const PYTHON_EXACT: ScheduleTolerance = { ...PYTHON_ENVELOPE, releaseMs: 300 };

/** Differences between a session's write schedule and the reference; empty = equivalent. */
export function compareSchedule(actual: Trace, reference: Trace, tol: ScheduleTolerance = PYTHON_ENVELOPE): string[] {
  const a = writeSchedule(actual);
  const r = writeSchedule(reference);
  const problems: string[] = [];
  if (a.sizes.join() !== r.sizes.join()) problems.push(`chunk sizes ${a.sizes.join(',')} ≠ ${r.sizes.join(',')}`);
  else if (a.hex !== r.hex) problems.push('same chunk sizes but different bytes');
  a.gaps.forEach((g, i) => {
    if (g < tol.minGapMs || g > tol.maxGapMs) problems.push(`gap before write ${i + 1} is ${g} ms (allowed ${tol.minGapMs}–${tol.maxGapMs})`);
  });
  const [lo, hi] = tol.sendFactor;
  if (a.sendMs < r.sendMs * lo || a.sendMs > r.sendMs * hi) {
    problems.push(`send took ${a.sendMs} ms (reference ${r.sendMs} ms, allowed ×${lo}–×${hi})`);
  }
  if (!Number.isFinite(tol.releaseMs)) {
    // release not checked
  } else if ((a.releaseMs === undefined) !== (r.releaseMs === undefined)) {
    problems.push(`release: ${a.releaseMs ?? 'stayed connected'} vs reference ${r.releaseMs ?? 'stayed connected'}`);
  } else if (a.releaseMs !== undefined && Math.abs(a.releaseMs - r.releaseMs!) > tol.releaseMs) {
    problems.push(`disconnected ${a.releaseMs} ms after the last write (reference ${r.releaseMs} ms ±${tol.releaseMs})`);
  }
  return problems;
}
