/**
 * Loading bundled fonts into a canvas factory. Each (font, weight, style) is registered under its own family name
 * (`p1l-inter-800`), because @napi-rs/canvas can't select weights within one family. Both the browser and Node
 * use the same files, so text measures the same everywhere.
 */
import type { CanvasFactory } from '../render/canvas.ts';
import { DEFAULT_FONT, fallbackFontInfo, fontInfo, nearestWeight } from './registry.ts';

/** Reads a font file from app/core/assets/fonts/ by file name. */
export type FontFileResolver = (file: string) => Promise<Uint8Array>;

export function fontFile(id: string, weight: number, italic = false): string {
  return `${id}-${weight}${italic ? '-italic' : ''}.woff2`;
}

export function fontFamilyName(id: string, weight: number, italic = false): string {
  return `p1l-${id}-${weight}${italic ? '-italic' : ''}`;
}

/** Snap a request to a font we bundle: unknown id → default font; weight → nearest available. */
export function resolveFont(id: string | undefined, weight: number, italic = false): { id: string; weight: number; italic: boolean } {
  const info = fontInfo(id ?? DEFAULT_FONT) ?? fontInfo(DEFAULT_FONT)!;
  return { id: info.id, weight: nearestWeight(info, weight), italic: italic && info.italic };
}

/** The face a load request names: a fallback font at its one weight, else the bundled font `resolveFont` picks. */
function resolveFace(id: string | undefined, weight: number, italic = false): { id: string; weight: number; italic: boolean } {
  const fb = fallbackFontInfo(id);
  return fb ? { id: fb.id, weight: fb.weight, italic: false } : resolveFont(id, weight, italic);
}

/** Browser resolver: the font files ship as Vite assets next to the source. */
export const browserFontResolver: FontFileResolver = async (file) => {
  const res = await fetch(new URL(`../../assets/fonts/${file}`, import.meta.url));
  if (!res.ok) throw new Error(`font ${file}: HTTP ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
};

const loaded = new WeakMap<CanvasFactory, Map<string, Promise<void>>>();

/**
 * Register the given fonts with the factory (once per factory). Resolves when all are usable. Ids are bundled
 * fonts (snapped like `resolveFont`) or fallback fonts (`FALLBACK_FONTS`).
 */
export async function loadFonts(
  factory: CanvasFactory,
  resolver: FontFileResolver,
  fonts: Iterable<{ id: string | undefined; weight: number; italic?: boolean }>,
): Promise<void> {
  let cache = loaded.get(factory);
  if (!cache) loaded.set(factory, (cache = new Map()));
  const jobs: Promise<void>[] = [];
  for (const req of fonts) {
    const f = resolveFace(req.id, req.weight, req.italic);
    const family = fontFamilyName(f.id, f.weight, f.italic);
    let job = cache.get(family);
    if (!job) {
      job = resolver(fontFile(f.id, f.weight, f.italic)).then((data) =>
        factory.registerFont(data, family, { weight: String(f.weight), style: f.italic ? 'italic' : 'normal' }));
      job.catch(() => cache.delete(family));
      cache.set(family, job);
    }
    jobs.push(job);
  }
  await Promise.all(jobs);
}
