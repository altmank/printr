/**
 * P1L wire protocol: Bitmap1 → print-job packets. A byte-exact port of python/p1l/protocol.py
 * (spec: docs/protocol.md; tests compare against fixtures generated from the Python package).
 */
import type { Bitmap1 } from '../bitmap.ts';
import type { PrinterStatus } from '../printer/types.ts';

/** Dots across the print head (48 mm at 8 dots/mm). */
export const HEAD_DOTS = 384;
/** Bytes per head row. */
export const ROW_BYTES = HEAD_DOTS / 8;
/** Blank rows the official app appends after every image. */
export const FEED_ROWS = 5;
/** First packet of every job: ":Z\0\0\0\0\0\n". */
export const JOB_HEADER: Uint8Array = Uint8Array.of(0x3a, 0x5a, 0, 0, 0, 0, 0, 0x0a);

const ROW_MARK = 0x3c; // '<'
const MAX_U16 = 0xffff;

/**
 * Encode one label into the job's 3 packets: [JOB_HEADER, size header, row data].
 * Identical consecutive rows (including the 5 appended feed rows) are run-length grouped; each run is
 * `'<' cntL cntH lead trail bits…`, where lead/trail count the all-white bytes skipped at either end.
 */
export function encodeJob(bitmap: Bitmap1): Uint8Array[] {
  if (bitmap.width !== HEAD_DOTS || bitmap.stride !== ROW_BYTES) {
    throw new RangeError(`bitmap must be ${HEAD_DOTS} dots wide, got ${bitmap.width}`);
  }
  if (bitmap.data.length < bitmap.height * ROW_BYTES) {
    throw new RangeError(`bitmap data is ${bitmap.data.length} bytes, expected ${bitmap.height * ROW_BYTES}`);
  }
  const n = bitmap.height + FEED_ROWS;
  if (n > MAX_U16) throw new RangeError(`bitmap too tall: ${bitmap.height} rows`);

  // Image rows followed by the blank feed rows, as one packed buffer.
  const rows = new Uint8Array(n * ROW_BYTES);
  rows.set(bitmap.data.subarray(0, bitmap.height * ROW_BYTES));

  const out = new Uint8Array(n * (5 + ROW_BYTES)); // worst case: every row its own run, no white bytes
  let len = 0;
  let start = 0;
  for (let i = 1; i <= n; i++) {
    if (i === n || !sameRow(rows, i, start)) {
      len = writeRun(out, len, rows.subarray(start * ROW_BYTES, (start + 1) * ROW_BYTES), i - start);
      start = i;
    }
  }
  if (len > MAX_U16) throw new RangeError(`encoded job too large: ${len} bytes`);

  const sizeHeader = Uint8Array.of(0x3a, ROW_BYTES, n & 0xff, n >> 8, len & 0xff, len >> 8, 0, FEED_ROWS);
  return [JOB_HEADER.slice(), sizeHeader, out.slice(0, len)];
}

function sameRow(rows: Uint8Array, a: number, b: number): boolean {
  const pa = a * ROW_BYTES;
  const pb = b * ROW_BYTES;
  for (let k = 0; k < ROW_BYTES; k++) if (rows[pa + k] !== rows[pb + k]) return false;
  return true;
}

/** Append one run record for `count` repetitions of `row`; returns the new length. */
function writeRun(out: Uint8Array, at: number, row: Uint8Array, count: number): number {
  let lead = 0;
  while (lead < ROW_BYTES && row[lead] === 0) lead++;
  out[at++] = ROW_MARK;
  out[at++] = count & 0xff;
  out[at++] = count >> 8;
  if (lead === ROW_BYTES) {
    out[at++] = ROW_BYTES;
    out[at++] = 0;
    return at;
  }
  let end = ROW_BYTES;
  while (row[end - 1] === 0) end--;
  out[at++] = lead;
  out[at++] = ROW_BYTES - end;
  out.set(row.subarray(lead, end), at);
  return at + (end - lead);
}

/**
 * Best-effort decode of an ae02 notification (`3A xx 94 00 yy 3C 00 0A`; mostly unknown).
 * busy = byte 1 bit 3; level = byte 4. Both are undefined unless the frame has the known 8-byte shape.
 */
export function parseStatus(data: Uint8Array, at: number = Date.now()): PrinterStatus {
  const raw = Array.from(data, (b) => b.toString(16).padStart(2, '0')).join('');
  if (data.length === 8 && data[0] === 0x3a && data[7] === 0x0a) {
    return { raw, busy: (data[1]! & 0x08) !== 0, level: data[4]!, at };
  }
  return { raw, at };
}
