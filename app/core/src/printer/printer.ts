/**
 * Printer: encodes a Bitmap1, chunks and paces it over a Transport, then waits for the printer to finish.
 * Platform-independent; all BLE details live in the Transport.
 */
import type { Bitmap1 } from '../bitmap.ts';
import { encodeJob, parseStatus } from '../encode/encode.ts';
import type { DeviceInfo, Transport } from '../transport/types.ts';
import type { PrinterApi, PrinterErrorCode, PrinterStatus, PrintOptions, PrintProgress } from './types.ts';
import { DEFAULT_PACE, planJob, type Pace } from './pacing.ts';

export class PrinterError extends Error {
  readonly code: PrinterErrorCode;

  constructor(code: PrinterErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'PrinterError';
    this.code = code;
  }
}

export interface PrinterOptions {
  /**
   * After the last byte, how long to wait for the printer to report busy before assuming it printed
   * without reporting (ms). Also the whole post-send wait when no status ever arrives. Default 1500.
   */
  noStatusGapMs?: number;
  /**
   * While busy, the printer reports about every 400 ms, and it may stop reporting without a final idle frame
   * (seen on P1L-200352). This much silence after a busy frame counts as idle (ms). Default 1500.
   */
  statusSilenceMs?: number;
  /** Default `PrintOptions.timeoutMs`. Default 20000 (printer timeout). */
  timeoutMs?: number;
  /**
   * Disconnect this long after a job's last write (ms); the next print reconnects to the same device without a
   * picker, and never while the printer still reports busy. Unset = stay connected. python/p1l disconnects 2.5 s after
   * the last write, after the printer has gone quiet.
   */
  releaseAfterMs?: number;
  /**
   * Hand whole jobs to `transport.writeJob` when it has one, with a send schedule from `planJob` (`pace`). Default
   * false until the native transports honour `WriteJobOptions.at`: unpaced native writes overran the printer's buffer
   * (blank labels fed) on jobs over ~1.5 KB.
   */
  nativeJobs?: boolean;
  /** Send schedule model for native jobs. Default DEFAULT_PACE (one chunk per 23 ms, 2.5 KB buffer ceiling). */
  pace?: Pace;
}

interface Job {
  readonly packets: Uint8Array[];
  readonly total: number;
  readonly options: PrintOptions;
}

export class Printer implements PrinterApi {
  readonly transport: Transport;
  readonly #noStatusGapMs: number;
  readonly #statusSilenceMs: number;
  readonly #nativeJobs: boolean;
  readonly #pace: Pace;
  readonly #timeoutMs: number;
  readonly #releaseAfterMs: number | undefined;
  #releaseTimer: ReturnType<typeof setTimeout> | undefined;
  /** True when the link is down because this Printer released it (so the next job may reconnect). */
  #released = false;
  readonly #statusCbs = new Set<(s: PrinterStatus) => void>();
  #device: DeviceInfo | null = null;
  #status: PrinterStatus | null = null;
  /** Aborts the job on the wire (user abort or link drop). */
  #active: AbortController | null = null;
  /** Tail of the FIFO print queue. */
  #queue: Promise<void> = Promise.resolve();

  constructor(transport: Transport, options: PrinterOptions = {}) {
    this.transport = transport;
    this.#noStatusGapMs = options.noStatusGapMs ?? 1500;
    this.#statusSilenceMs = options.statusSilenceMs ?? 1500;
    this.#nativeJobs = options.nativeJobs ?? false;
    this.#pace = options.pace ?? DEFAULT_PACE;
    this.#timeoutMs = options.timeoutMs ?? 20000;
    this.#releaseAfterMs = options.releaseAfterMs;
    transport.onNotify((data) => this.#onNotify(data));
    transport.onDisconnect(() =>
      this.#active?.abort(new PrinterError('disconnected', 'printer disconnected during the print')),
    );
  }

  get device(): DeviceInfo | null {
    return this.#device;
  }

  get connected(): boolean {
    return this.transport.connected;
  }

  get status(): PrinterStatus | null {
    return this.#status;
  }

  async connect(options: { signal?: AbortSignal } = {}): Promise<DeviceInfo> {
    this.#cancelRelease();
    try {
      this.#device = await this.transport.connect(options);
    } catch (err) {
      if (options.signal?.aborted) throw new PrinterError('aborted', 'connect aborted', { cause: err });
      throw new PrinterError('transport', `connect failed: ${errorMessage(err)}`, { cause: err });
    }
    return this.#device;
  }

  async disconnect(): Promise<void> {
    this.#cancelRelease();
    this.#released = false;
    this.#device = null;
    await this.transport.disconnect();
  }

  onStatus(cb: (s: PrinterStatus) => void): () => void {
    this.#statusCbs.add(cb);
    return () => this.#statusCbs.delete(cb);
  }

  /** Queue one label. Jobs run one at a time in call order; a failed job doesn't block the next. */
  print(bitmap: Bitmap1, options: PrintOptions = {}): Promise<void> {
    let packets: Uint8Array[];
    try {
      packets = encodeJob(bitmap);
    } catch (err) {
      return Promise.reject(new PrinterError('bad-bitmap', errorMessage(err), { cause: err }));
    }
    const job: Job = { packets, total: packets.reduce((n, p) => n + p.length, 0), options };
    const turn = this.#queue.then(() => this.#run(job));
    this.#queue = turn.catch(() => undefined);
    const signal = options.signal;
    if (!signal) return turn;
    // Settle as soon as the caller aborts, even while still waiting in the queue.
    return new Promise<void>((resolve, reject) => {
      const onAbort = (): void => reject(new PrinterError('aborted', 'print aborted'));
      if (signal.aborted) onAbort();
      signal.addEventListener('abort', onAbort, { once: true });
      turn.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
    });
  }

  async #run(job: Job): Promise<void> {
    const { signal: userSignal, onProgress } = job.options;
    if (userSignal?.aborted) throw new PrinterError('aborted', 'print aborted');
    const progress = (p: PrintProgress): void => onProgress?.(p);
    this.#cancelRelease();
    if (!this.transport.connected && this.#released && this.#device) {
      progress({ phase: 'connecting', sent: 0, total: job.total });
      await this.connect(userSignal ? { signal: userSignal } : {});
    }
    if (!this.transport.connected) throw new PrinterError('not-connected', 'printer is not connected');

    const control = new AbortController();
    const onUserAbort = (): void => control.abort(new PrinterError('aborted', 'print aborted'));
    userSignal?.addEventListener('abort', onUserAbort, { once: true });
    this.#active = control;
    let seenBusy = false;
    const unwatch = this.onStatus((s) => {
      if (s.busy) seenBusy = true;
    });
    const timeoutMs = job.options.timeoutMs ?? this.#timeoutMs;

    try {
      // A previous label may still be printing (e.g. it finished by the no-status fallback).
      if (this.#status?.busy === true) await this.#waitIdle(timeoutMs, control.signal);
      seenBusy = false;

      await this.#send(job, control.signal, progress);
      const sentAt = Date.now();
      progress({ phase: 'printing', sent: job.total, total: job.total });

      // No busy report within the gap means the printer doesn't report, or it finished before we looked.
      const started = seenBusy || (await this.#waitStatus((s) => s.busy === true, this.#noStatusGapMs, control.signal));
      if (started && this.#status?.busy === true) {
        await this.#waitIdle(timeoutMs, control.signal);
      }
      // Release no earlier than releaseAfterMs after the last write, and never while the printer still reports busy.
      if (this.#releaseAfterMs !== undefined) this.#scheduleRelease(this.#releaseAfterMs - (Date.now() - sentAt));
      progress({ phase: 'done', sent: job.total, total: job.total });
    } finally {
      unwatch();
      userSignal?.removeEventListener('abort', onUserAbort);
      if (this.#active === control) this.#active = null;
    }
  }

  #scheduleRelease(delayMs: number): void {
    this.#releaseTimer = setTimeout(() => {
      this.#releaseTimer = undefined;
      if (!this.transport.connected) return;
      this.#released = true;
      this.transport.disconnect().catch(() => undefined);
    }, Math.max(0, delayMs));
  }

  #cancelRelease(): void {
    clearTimeout(this.#releaseTimer);
    this.#releaseTimer = undefined;
  }

  async #send(job: Job, signal: AbortSignal, progress: (p: PrintProgress) => void): Promise<void> {
    // Read fresh each job: some transports only learn their MTU on connect.
    const chunk = this.transport.maxChunk;
    const delayMs = this.transport.chunkDelayMs;
    let sent = 0;
    progress({ phase: 'sending', sent, total: job.total });
    if (this.#nativeJobs && this.transport.writeJob) {
      signal.throwIfAborted();
      if (!this.transport.connected) throw new PrinterError('disconnected', 'printer disconnected during the print');
      try {
        // Not abortable midway: a half-sent image would leave the printer waiting for rows.
        const at = planJob(job.packets, chunk, this.#pace).map((c) => c.at);
        await this.transport.writeJob(job.packets, { maxChunk: chunk, gapMs: delayMs, at });
      } catch (err) {
        throw new PrinterError('transport', `write failed: ${errorMessage(err)}`, { cause: err });
      }
      progress({ phase: 'sending', sent: job.total, total: job.total });
      return;
    }
    for (const packet of job.packets) {
      for (let i = 0; i < packet.length; i += chunk) {
        if (sent > 0) await delay(delayMs, signal);
        signal.throwIfAborted();
        if (!this.transport.connected) throw new PrinterError('disconnected', 'printer disconnected during the print');
        const part = packet.subarray(i, Math.min(i + chunk, packet.length));
        try {
          await this.transport.write(part);
        } catch (err) {
          signal.throwIfAborted();
          throw new PrinterError('transport', `write failed: ${errorMessage(err)}`, { cause: err });
        }
        sent += part.length;
        progress({ phase: 'sending', sent, total: job.total });
      }
    }
  }

  /**
   * Resolves when the printer reports idle, or has been silent for statusSilenceMs since its last frame.
   * Rejects with 'timeout' if it keeps reporting busy for `ms`, or with the signal's reason on abort.
   */
  #waitIdle(ms: number, signal: AbortSignal): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      if (signal.aborted) {
        reject(signal.reason);
        return;
      }
      let quiet: ReturnType<typeof setTimeout> | undefined;
      const finish = (fn: () => void): void => {
        clearTimeout(quiet);
        clearTimeout(hard);
        unwatch();
        signal.removeEventListener('abort', onAbort);
        fn();
      };
      const armQuiet = (sinceLastMs: number): void => {
        clearTimeout(quiet);
        quiet = setTimeout(() => finish(resolve), Math.max(0, this.#statusSilenceMs - sinceLastMs));
      };
      const onAbort = (): void => finish(() => reject(signal.reason));
      const hard = setTimeout(
        () => finish(() => reject(new PrinterError('timeout', `printer still busy after ${ms} ms`))),
        ms,
      );
      const unwatch = this.onStatus((s) => {
        if (s.busy === false) finish(resolve);
        else armQuiet(0);
      });
      signal.addEventListener('abort', onAbort, { once: true });
      armQuiet(this.#status ? Date.now() - this.#status.at : 0);
    });
  }

  /** Resolves true once a status satisfies `pred`, false after `ms`; rejects with the signal's reason on abort. */
  #waitStatus(pred: (s: PrinterStatus) => boolean, ms: number, signal: AbortSignal): Promise<boolean> {
    return new Promise<boolean>((resolve, reject) => {
      if (signal.aborted) {
        reject(signal.reason);
        return;
      }
      const finish = (fn: () => void): void => {
        clearTimeout(timer);
        unwatch();
        signal.removeEventListener('abort', onAbort);
        fn();
      };
      const onAbort = (): void => finish(() => reject(signal.reason));
      const timer = setTimeout(() => finish(() => resolve(false)), ms);
      const unwatch = this.onStatus((s) => {
        if (pred(s)) finish(() => resolve(true));
      });
      signal.addEventListener('abort', onAbort, { once: true });
    });
  }

  #onNotify(data: Uint8Array): void {
    const status = parseStatus(data);
    this.#status = status;
    for (const cb of [...this.#statusCbs]) cb(status);
  }
}

function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
