/**
 * Minimal PNG encoder for 1-bit print bitmaps: grayscale, bit depth 1, each dot upscaled to a crisp square.
 * Agents see exactly the dots the printer gets.
 */
import { deflateSync } from 'node:zlib';
import type { Bitmap1 } from '../../core/src/bitmap.ts';

const SIGNATURE = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

export interface PngOptions {
  /** Integer upscale, 1–8. Default 3. */
  scale?: number;
  /** Paper-coloured border in dots around the label so its edge is visible. Default 0. */
  border?: number;
}

/** Encode a bitmap (1 = black) as a PNG. */
export function bitmapToPng(bm: Bitmap1, options: PngOptions = {}): { png: Uint8Array; width: number; height: number } {
  const scale = Math.max(1, Math.min(8, Math.round(options.scale ?? 3)));
  const border = Math.max(0, Math.round(options.border ?? 0));
  const width = (bm.width + border * 2) * scale;
  const height = (bm.height + border * 2) * scale;
  const rowBytes = Math.ceil(width / 8);
  const raw = new Uint8Array((rowBytes + 1) * height);

  const row = new Uint8Array(rowBytes);
  for (let y = 0; y < bm.height + border * 2; y++) {
    row.fill(0xff); // grayscale 1-bit: 1 = white
    const sy = y - border;
    if (sy >= 0 && sy < bm.height) {
      for (let sx = 0; sx < bm.width; sx++) {
        if (((bm.data[sy * bm.stride + (sx >> 3)]! >> (7 - (sx & 7))) & 1) === 0) continue;
        const x0 = (sx + border) * scale;
        for (let x = x0; x < x0 + scale; x++) row[x >> 3] = row[x >> 3]! & ~(0x80 >> (x & 7));
      }
    }
    // padding bits past `width` stay 1 (white); decoders ignore them
    for (let r = 0; r < scale; r++) {
      const o = (y * scale + r) * (rowBytes + 1);
      raw[o] = 0; // filter: none
      raw.set(row, o + 1);
    }
  }

  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, width);
  v.setUint32(4, height);
  ihdr[8] = 1; // bit depth
  ihdr[9] = 0; // grayscale
  const parts = [SIGNATURE, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', new Uint8Array(0))];
  const png = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    png.set(p, o);
    o += p.length;
  }
  return { png, width, height };
}
