import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { encodeJob } from '../../src/encode/encode.ts';
import { createBitmap1, setDot } from '../../src/bitmap.ts';
import { DEFAULT_PACE, planJob, rowRuns, runTimes, type Pace, type PlannedChunk } from '../../src/printer/pacing.ts';

const job = (name: string): Uint8Array[] =>
  (JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8')) as { packets: string[] }).packets.map(
    (h) => Uint8Array.from(Buffer.from(h, 'hex')),
  );

/** Replay a schedule against the print model: most image bytes buffered, least lead (ms) before a run is due. */
function model(plan: readonly PlannedChunk[], data: Uint8Array, pace: Pace): { buffered: number; lead: number } {
  const table = runTimes(data, pace);
  let sent = 0;
  let t: number | undefined;
  let buffered = 0;
  let lead = Infinity;
  for (const { at, bytes } of plan) {
    if (bytes[0] !== 0x3c && sent === 0) continue;
    t ??= at + pace.startMs;
    sent += bytes.length;
    const freed = Math.max(0, ...table.filter(([, end]) => end <= at - t! + 1e-9).map(([b]) => b));
    buffered = Math.max(buffered, sent - freed);
    const k = table.findIndex(([b]) => b > sent);
    if (k >= 0) lead = Math.min(lead, t + (k ? table[k - 1]![1] : 0) - at - pace.minGapMs);
  }
  return { buffered, lead };
}

/** Modelled peak of the editor sample at the phone's 23 ms cadence, which printed clean. */
const PHONE_PROVEN_BYTES = 2378;

const PY_1024 = [0, 12, 24, 36, 48, 60, 119, 144, 169, 189, 214, 234, 259, 284, 304, 442, 469, 492, 516, 565, 618, 643, 668, 697, 721, 733];

describe('planJob', () => {
  it('matches the python planner on the small job', () => {
    const plan = planJob(job('job-p1lok.json'), 245);
    expect(plan.map((c) => c.bytes.length)).toEqual([8, 8, 245, 245, 245, 245, 245, 245, 70]);
    expect(plan.slice(0, 3).map((c) => c.at)).toEqual([0, 23, 46]);
  });

  it.each(['job-p1lok.json', 'job-editor-sample.json'])('never overruns and keeps a lead: %s', (name) => {
    const packets = job(name);
    for (const [pace, limit] of [
      [{ ...DEFAULT_PACE, minGapMs: 12, burstBytes: 1024 }, 1024],
      [DEFAULT_PACE, PHONE_PROVEN_BYTES],
    ] as const) {
      const plan = planJob(packets, 245, pace);
      expect(Buffer.concat(plan.map((c) => c.bytes))).toEqual(Buffer.concat(packets));
      const gaps = plan.slice(1).map((c, i) => c.at - plan[i]!.at);
      expect(Math.min(...gaps)).toBeGreaterThanOrEqual(0);
      const { buffered, lead } = model(plan, packets[2]!, pace);
      expect(buffered).toBeLessThanOrEqual(limit);
      expect(lead).toBeGreaterThan(0);
    }
  });

  it('an unpaced large job overruns the model', () => {
    const packets = job('job-editor-sample.json');
    const fast = planJob(packets, 245, { ...DEFAULT_PACE, burstBytes: 1e9 }).map((c, i) => ({ ...c, at: i * 14.5 }));
    expect(model(fast, packets[2]!, DEFAULT_PACE).buffered).toBeGreaterThan(3 * 1024);
  });

  it('is the steady phone cadence on a 30x50 label', () => {
    const plan = planJob(job('job-editor-sample.json'), 245);
    expect(new Set(plan.slice(1).map((c, i) => Math.round((c.at - plan[i]!.at) * 1000) / 1000))).toEqual(new Set([23]));
  });

  it('holds a tall dense job to the burst', () => {
    const bitmap = createBitmap1(384, 624);
    for (let y = 0; y < 624; y++) for (let x = 0; x < 384; x++) if ((y >> 2) % 2 || x % 2 === 0) setDot(bitmap, x, y, true);
    const packets = encodeJob(bitmap);
    const plan = planJob(packets, 245);
    expect(Math.max(...plan.slice(1).map((c, i) => c.at - plan[i]!.at))).toBeGreaterThan(DEFAULT_PACE.minGapMs);
    expect(model(plan, packets[2]!, DEFAULT_PACE).buffered).toBeLessThanOrEqual(DEFAULT_PACE.burstBytes);
  });

  it('sends a dense job on the same schedule as python', () => {
    // python: [round(at*1000) for at, _ in pacing.plan(job, 245, Pace(burst=1024, min_gap=0.012))]
    expect(planJob(job('job-editor-sample.json'), 245, { ...DEFAULT_PACE, burstBytes: 1024, minGapMs: 12 }).map((c) => Math.round(c.at))).toEqual(PY_1024);
  });

  it('rejects data that is not row runs', () => {
    expect(() => rowRuns(Uint8Array.of(0x3c, 1))).toThrow(RangeError);
  });
});
