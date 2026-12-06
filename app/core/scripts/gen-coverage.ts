/**
 * Writes src/fonts/coverage.ts: the code points each bundled font can draw, read from the cmaps of the WOFF2 files
 * in assets/fonts/. Text rendering uses it to replace characters no bundled font has (see src/fonts/fallback.ts).
 * Run after changing a font file: pnpm --dir app/core gen:coverage   (a test fails when the committed file is stale)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { brotliDecompressSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { fontFile } from '../src/fonts/load.ts';
import { FALLBACK_FONTS, FONTS } from '../src/fonts/registry.ts';

const FONTS_DIR = fileURLToPath(new URL('../assets/fonts/', import.meta.url));
const OUT = fileURLToPath(new URL('../src/fonts/coverage.ts', import.meta.url));

/** The raw `cmap` table of a WOFF2 file. cmap is never transformed in WOFF2, so it sits in the stream as is. */
function woff2Cmap(file: Uint8Array): DataView {
  const v = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (v.getUint32(0) !== 0x774f4632) throw new Error('not a WOFF2 file');
  const numTables = v.getUint16(12);
  const compressedSize = v.getUint32(20);
  let p = 48;
  const base128 = (): number => {
    let n = 0;
    for (let i = 0; i < 5; i++) {
      const b = v.getUint8(p++);
      n = n * 128 + (b & 0x7f);
      if (!(b & 0x80)) return n;
    }
    throw new Error('bad UIntBase128');
  };
  let offset = 0;
  let cmap: { offset: number; length: number } | undefined;
  for (let t = 0; t < numTables; t++) {
    const flags = v.getUint8(p++);
    const known = flags & 0x3f;
    if (known === 0x3f) p += 4; // explicit tag (never cmap: cmap is known-table index 0)
    const origLength = base128();
    const version = flags >> 6;
    const glyfOrLoca = known === 10 || known === 11;
    // glyf/loca are transformed at version 0; every other table is transformed at a non-zero version.
    const length = glyfOrLoca === (version === 0) ? base128() : origLength;
    if (known === 0) cmap = { offset, length };
    offset += length;
  }
  if (!cmap) throw new Error('no cmap table');
  const data = brotliDecompressSync(file.subarray(p, p + compressedSize));
  return new DataView(data.buffer, data.byteOffset + cmap.offset, cmap.length);
}

/** Code points mapped to a real glyph (not .notdef), from the best Unicode subtable (format 12, else 4). */
function cmapCodePoints(cmap: DataView): Set<number> {
  const subtables = new Map<number, number>();
  for (let i = 0; i < cmap.getUint16(2); i++) {
    const r = 4 + i * 8;
    const [platform, encoding, off] = [cmap.getUint16(r), cmap.getUint16(r + 2), cmap.getUint32(r + 4)];
    if (platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10))) subtables.set(cmap.getUint16(off), off);
  }
  const out = new Set<number>();
  const f12 = subtables.get(12);
  const f4 = subtables.get(4);
  if (f12 !== undefined) {
    for (let g = 0, n = cmap.getUint32(f12 + 12); g < n; g++) {
      const r = f12 + 16 + g * 12;
      const [start, end, glyph] = [cmap.getUint32(r), cmap.getUint32(r + 4), cmap.getUint32(r + 8)];
      for (let cp = start; cp <= end; cp++) if (glyph + cp - start !== 0) out.add(cp);
    }
  } else if (f4 !== undefined) {
    const segs = cmap.getUint16(f4 + 6) / 2;
    const ends = f4 + 14;
    const starts = ends + segs * 2 + 2;
    const deltas = starts + segs * 2;
    const rangeOffsets = deltas + segs * 2;
    for (let s = 0; s < segs; s++) {
      const [end, start] = [cmap.getUint16(ends + s * 2), cmap.getUint16(starts + s * 2)];
      const delta = cmap.getInt16(deltas + s * 2);
      const ro = cmap.getUint16(rangeOffsets + s * 2);
      for (let cp = start; cp <= end && cp !== 0xffff; cp++) {
        let glyph = 0;
        if (!ro) glyph = (cp + delta) & 0xffff;
        else {
          const raw = cmap.getUint16(rangeOffsets + s * 2 + ro + (cp - start) * 2);
          if (raw) glyph = (raw + delta) & 0xffff;
        }
        if (glyph) out.add(cp);
      }
    }
  } else throw new Error('no Unicode cmap subtable (format 4 or 12)');
  return out;
}

/** Sorted inclusive ranges, flattened: [start, end, start, end, …]. */
function ranges(cps: Iterable<number>): number[] {
  const out: number[] = [];
  for (const cp of [...cps].sort((a, b) => a - b)) {
    if (out.length && out[out.length - 1] === cp - 1) out[out.length - 1] = cp;
    else out.push(cp, cp);
  }
  return out;
}

const codePoints = (file: string): Set<number> => cmapCodePoints(woff2Cmap(readFileSync(FONTS_DIR + file)));

/** Coverage ranges per font id. A family's coverage is what all its weights share, so every weight draws the same text. */
export function coverage(): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const f of FONTS) {
    const [first, ...rest] = f.weights.map((w) => codePoints(fontFile(f.id, w)));
    out[f.id] = ranges([...first!].filter((cp) => rest.every((s) => s.has(cp))));
  }
  for (const f of FALLBACK_FONTS) out[f.id] = ranges(codePoints(fontFile(f.id, f.weight)));
  return out;
}

function source(): string {
  const body = Object.entries(coverage()).map(([id, r]) => `  '${id}': [${r.join(',')}],`).join('\n');
  return `// Generated by scripts/gen-coverage.ts from assets/fonts/*.woff2. Do not edit; run \`pnpm gen:coverage\`.

/** Per font id: the code points every weight of the font maps to a glyph, as inclusive ranges [start, end, …]. */
export const COVERAGE: Readonly<Record<string, readonly number[]>> = {
${body}
};
`;
}

if (import.meta.main) {
  writeFileSync(OUT, source());
  console.log('wrote src/fonts/coverage.ts');
}
