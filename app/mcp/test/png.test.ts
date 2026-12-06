import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { createBitmap1, setDot } from '../../core/src/bitmap.ts';
import { bitmapToPng } from '../src/png.ts';

function decode(png: Uint8Array) {
  const v = new DataView(png.buffer, png.byteOffset);
  let o = 8;
  let width = 0, height = 0;
  const idat: Uint8Array[] = [];
  while (o < png.length) {
    const len = v.getUint32(o);
    const type = String.fromCharCode(...png.subarray(o + 4, o + 8));
    const data = png.subarray(o + 8, o + 8 + len);
    if (type === 'IHDR') { width = v.getUint32(o + 8); height = v.getUint32(o + 12); }
    if (type === 'IDAT') idat.push(data);
    o += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const rowBytes = Math.ceil(width / 8);
  const black = (x: number, y: number) => ((raw[y * (rowBytes + 1) + 1 + (x >> 3)]! >> (7 - (x & 7))) & 1) === 0;
  return { width, height, black };
}

describe('bitmapToPng', () => {
  it('upscales each dot to a crisp square, with a white border', () => {
    const bm = createBitmap1(16, 4);
    setDot(bm, 0, 0, true);
    setDot(bm, 15, 3, true);
    const { png, width, height } = bitmapToPng(bm, { scale: 3, border: 1 });
    const d = decode(png);
    expect([d.width, d.height]).toEqual([width, height]);
    expect([width, height]).toEqual([54, 18]);
    expect(d.black(2, 2)).toBe(false); // border
    expect(d.black(3, 3) && d.black(5, 5)).toBe(true); // dot (0,0)
    expect(d.black(6, 3)).toBe(false);
    expect(d.black(48, 12) && d.black(50, 14)).toBe(true); // dot (15,3)
  });

  it('starts with the PNG signature', () => {
    const { png } = bitmapToPng(createBitmap1(384, 240));
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  });
});
