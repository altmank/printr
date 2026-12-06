import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createBitmap1, setDot } from '../../src/bitmap.ts';
import { HEAD_DOTS, ROW_BYTES } from '../../src/encode/encode.ts';
import { stickRisk } from '../../src/render/ink.ts';

/** Rows [from, to) black from dot x0 to x1 (exclusive). */
function bars(width: number, ...ranges: Array<[number, number, number?, number?]>) {
  const bm = createBitmap1(width, 240);
  for (const [from, to, x0 = 0, x1 = width] of ranges) {
    for (let y = from; y < to; y++) for (let x = x0; x < x1; x++) setDot(bm, x, y, true);
  }
  return bm;
}

describe('stickRisk', () => {
  it('flags full-width black bands of at least 8 rows', () => {
    expect(stickRisk(bars(384, [8, 48], [100, 107], [200, 240])).bands).toEqual([
      { y0: 8, y1: 48 },
      { y0: 200, y1: 240 },
    ]);
  });

  it('flags bars wider than 55% of the width (212+ of 384) wherever they sit', () => {
    expect(stickRisk(bars(384, [8, 48, 12, 372])).bands).toEqual([{ y0: 8, y1: 48 }]); // 360, inset 12
    expect(stickRisk(bars(384, [8, 48, 48, 336])).bands).toEqual([{ y0: 8, y1: 48 }]); // 288 pill
    expect(stickRisk(bars(384, [8, 48, 100, 312])).bands).toEqual([{ y0: 8, y1: 48 }]); // 212
  });

  it('ignores bars up to 55% (211 of 384), however dark', () => {
    expect(stickRisk(bars(384, [8, 48, 96, 288])).bands).toEqual([]); // 192 pill
    expect(stickRisk(bars(384, [8, 48, 0, 211])).bands).toEqual([]);
  });

  it('counts a bar with white text knocked out (80% black over the span)', () => {
    const bm = bars(384, [8, 48, 12, 372]);
    for (let y = 20; y < 36; y++) for (let x = 100; x < 160; x++) setDot(bm, x, y, false);
    expect(stickRisk(bm).bands).toEqual([{ y0: 8, y1: 48 }]);
  });

  it('a stray dot far away neither hides a bar nor turns a short bar into one', () => {
    expect(stickRisk(bars(384, [8, 48, 0, 200], [8, 48, 383, 384])).bands).toEqual([]);
    expect(stickRisk(bars(384, [8, 48, 20, 370], [8, 48, 0, 1])).bands).toEqual([{ y0: 8, y1: 48 }]);
  });

  it('needs 80% black: an edge-to-edge outline is not a band', () => {
    expect(stickRisk(bars(384, [8, 48, 0, 4], [8, 48, 380, 384])).bands).toEqual([]);
  });

  it("uses the label's own width (narrow media)", () => {
    expect(stickRisk(bars(320, [0, 20])).bands).toEqual([{ y0: 0, y1: 20 }]);
    expect(stickRisk(bars(320, [0, 20, 0, 177])).bands).toEqual([{ y0: 0, y1: 20 }]); // > 55% of 320 = 176
    expect(stickRisk(bars(320, [0, 20, 0, 176])).bands).toEqual([]);
  });
});

/** The image rows of a job fixture (its data packet's row runs), feed rows dropped. */
function jobBitmap(name: string) {
  const job = JSON.parse(readFileSync(new URL(`../printer/fixtures/${name}`, import.meta.url), 'utf8')) as { packets: string[] };
  const data = Buffer.from(job.packets[2]!, 'hex');
  const rows: Uint8Array[] = [];
  for (let i = 0; i < data.length;) {
    const count = data[i + 1]! | (data[i + 2]! << 8), lead = data[i + 3]!, trail = data[i + 4]!;
    const row = new Uint8Array(ROW_BYTES);
    row.set(data.subarray(i + 5, i + 5 + ROW_BYTES - lead - trail), lead);
    for (let n = 0; n < count; n++) rows.push(row);
    i += 5 + Math.max(0, ROW_BYTES - lead - trail);
  }
  const bm = createBitmap1(HEAD_DOTS, rows.length - 5);
  for (let y = 0; y < bm.height; y++) bm.data.set(rows[y]!, y * bm.stride);
  return bm;
}

describe('stickRisk on real print jobs', () => {
  it('flags the GARBAGE PICKUP label that stuck (full-width title bar, rows 8-47)', () => {
    const bands = stickRisk(jobBitmap('job-pickup-days.json')).bands;
    expect(bands.length).toBeGreaterThan(0);
    expect(bands[0]!.y0).toBeLessThan(20);
  });

  it('does not flag the plain "P1L OK" test label', () => {
    expect(stickRisk(jobBitmap('job-p1lok.json')).bands).toEqual([]);
  });
});
