/**
 * Send schedule for one print job.
 *
 * Writes without response have no flow control. Unpaced native writes (~12 ms per 245 B) of a 5.7 KB job fed blank
 * labels, which looks like a receive overrun. The default is one chunk every 23 ms (~10.6 KB/s, the phone's
 * cadence), which prints most labels clean. Nothing shows that a slower stream runs the printer dry: printing
 * starts ~280 ms after the first write, with ~2.5 KB already buffered.
 *
 * On tall or dense labels the plan also keeps the modelled buffer under `burstBytes` (2.5 KB): a chunk waits until
 * the printer would have printed enough rows to make room. The row model (`blankRowMs` plus up to
 * `denseRowMs - blankRowMs` more in proportion to a row's inked span, from the first image byte + `startMs`) is an
 * unmeasured guess, and the ceiling is a conservative guard, untested on paper. Same planner as python/p1l/pacing.py.
 */
import { ROW_BYTES } from '../encode/encode.ts';

export interface Pace {
  /** ms to print a fully inked row. */
  readonly denseRowMs: number;
  /** ms to print a blank row. */
  readonly blankRowMs: number;
  /** Most image bytes allowed in the printer's buffer (modelled). */
  readonly burstBytes: number;
  /** Least time between chunks, ms. */
  readonly minGapMs: number;
  /** Time from the first image byte to the first printed row, ms. */
  readonly startMs: number;
}

export const DEFAULT_PACE: Pace = { denseRowMs: 5, blankRowMs: 2, burstBytes: 2560, minGapMs: 23, startMs: 0 };

export interface PlannedChunk {
  /** Earliest send time, ms after the job's first write. */
  readonly at: number;
  readonly bytes: Uint8Array;
}

const RUN_START = 0x3c;

/** Cumulative [byteEnd, rowEnd] for each row run of an image-data packet. */
export function rowRuns(data: Uint8Array): Array<readonly [number, number]> {
  const out: Array<readonly [number, number]> = [];
  let i = 0;
  let rows = 0;
  while (i < data.length) {
    if (data[i] !== RUN_START || i + 5 > data.length) throw new RangeError(`not a row run at byte ${i}`);
    const count = data[i + 1]! | (data[i + 2]! << 8);
    i += 5 + Math.max(0, ROW_BYTES - data[i + 3]! - data[i + 4]!);
    rows += count;
    out.push([i, rows]);
  }
  if (i !== data.length) throw new RangeError('row run overruns the packet');
  return out;
}

/** Cumulative [byteEnd, ms from the first printed row to the end of the run] for each row run. */
export function runTimes(data: Uint8Array, pace: Pace): Array<readonly [number, number]> {
  const out: Array<readonly [number, number]> = [];
  let t = 0;
  let prevB = 0;
  let prevR = 0;
  for (const [b, r] of rowRuns(data)) {
    const span = b - prevB - 5; // inked bytes in this run's row
    t += (r - prevR) * (pace.blankRowMs + ((pace.denseRowMs - pace.blankRowMs) * span) / ROW_BYTES);
    out.push([b, t]);
    prevB = b;
    prevR = r;
  }
  return out;
}

/** The chunks of one job's packets, each with its earliest send time. */
export function planJob(packets: readonly Uint8Array[], maxChunk: number, pace: Pace = DEFAULT_PACE): PlannedChunk[] {
  const out: PlannedChunk[] = [];
  let last: number | undefined;
  let t0: number | undefined;
  for (const pkt of packets) {
    const table = pkt[0] === RUN_START ? runTimes(pkt, pace) : undefined;
    for (let i = 0; i < pkt.length; i += maxChunk) {
      const bytes = pkt.subarray(i, i + maxChunk);
      let at = last === undefined ? 0 : last + pace.minGapMs;
      if (table) {
        t0 ??= at + pace.startMs;
        const need = i + bytes.length - pace.burstBytes; // bytes the printer must have consumed first
        if (need > 0 && last !== undefined) {
          const done = table.find(([b]) => b >= need)![1];
          at = Math.max(at, t0 + done);
        }
      }
      out.push({ at, bytes });
      last = at;
    }
  }
  return out;
}
