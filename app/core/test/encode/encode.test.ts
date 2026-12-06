import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createBitmap1, setDot } from '../../src/bitmap.ts';
import { encodeJob, FEED_ROWS, HEAD_DOTS, JOB_HEADER, parseStatus, ROW_BYTES } from '../../src/encode/encode.ts';

const FIXTURES = fileURLToPath(new URL('../fixtures/encode/', import.meta.url));

interface FixtureMeta {
  width: number;
  height: number;
  packetLengths: number[];
}

const names = readdirSync(FIXTURES)
  .filter((f) => f.endsWith('.json'))
  .map((f) => f.slice(0, -'.json'.length))
  .sort();

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

describe('encodeJob matches python/p1l/protocol.py byte for byte', () => {
  it('has the expected fixture set', () => {
    expect(names).toEqual(
      expect.arrayContaining(['blank', 'black', 'checker', 'text-pipe', 'dot-col0', 'dot-col383', 'long-run', 'rows-300']),
    );
  });

  it.each(names)('%s', (name) => {
    const meta = JSON.parse(readFileSync(`${FIXTURES}${name}.json`, 'utf8')) as FixtureMeta;
    const data = new Uint8Array(readFileSync(`${FIXTURES}${name}.bits`));
    const expected = new Uint8Array(readFileSync(`${FIXTURES}${name}.job`));
    const bitmap = { width: meta.width, height: meta.height, stride: Math.ceil(meta.width / 8), data };

    const packets = encodeJob(bitmap);

    expect(packets.map((p) => p.length)).toEqual(meta.packetLengths);
    expect(Buffer.from(concat(packets)).equals(Buffer.from(expected))).toBe(true);
  });
});

describe('encodeJob', () => {
  it('rejects bitmaps that are not 384 dots wide', () => {
    expect(() => encodeJob(createBitmap1(383, 10))).toThrow(RangeError);
    expect(() => encodeJob(createBitmap1(400, 10))).toThrow(RangeError);
  });

  it('rejects truncated bitmap data', () => {
    expect(() => encodeJob({ width: HEAD_DOTS, height: 2, stride: ROW_BYTES, data: new Uint8Array(ROW_BYTES) })).toThrow(
      RangeError,
    );
  });

  it('merges a blank tail into the feed rows and writes the size header', () => {
    const bm = createBitmap1(HEAD_DOTS, 3);
    setDot(bm, 9, 0, true);
    const [header, size, data] = encodeJob(bm);
    expect(header).toEqual(JOB_HEADER);
    // 1 inked row, then 2 blank rows + 5 feed rows as one run of 7.
    expect(Array.from(data!)).toEqual([0x3c, 1, 0, 1, 46, 0x40, 0x3c, 7, 0, ROW_BYTES, 0]);
    expect(Array.from(size!)).toEqual([0x3a, ROW_BYTES, 3 + FEED_ROWS, 0, data!.length, 0, 0, FEED_ROWS]);
  });

  it('does not alias JOB_HEADER', () => {
    const [header] = encodeJob(createBitmap1(HEAD_DOTS, 1));
    header![0] = 0;
    expect(JOB_HEADER[0]).toBe(0x3a);
  });
});

describe('parseStatus', () => {
  it('decodes busy and level from the known frame', () => {
    const s = parseStatus(Uint8Array.of(0x3a, 0x08, 0x94, 0, 0x39, 0x3c, 0, 0x0a), 42);
    expect(s).toEqual({ raw: '3a089400393c000a', busy: true, level: 0x39, at: 42 });
  });

  it('reports idle', () => {
    const s = parseStatus(Uint8Array.of(0x3a, 0x00, 0x94, 0, 0x3c, 0x3c, 0, 0x0a), 1);
    expect(s.busy).toBe(false);
    expect(s.level).toBe(0x3c);
  });

  it('keeps only raw for unknown frames', () => {
    expect(parseStatus(Uint8Array.of(1, 2, 0xab), 7)).toEqual({ raw: '0102ab', at: 7 });
    expect(parseStatus(Uint8Array.of(0x3a, 8, 0, 0, 0, 0, 0, 0x0b), 7)).toEqual({ raw: '3a0800000000000b', at: 7 });
  });
});
