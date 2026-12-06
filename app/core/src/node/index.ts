/**
 * Node-only helpers: a canvas factory backed by @napi-rs/canvas, and file resolvers for fonts and library assets.
 * Import from `@p1l/core/node`; never from browser code.
 */
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas';
import type { FontFileResolver } from '../fonts/load.ts';
import { setIconJsonLoader, type IconJsonLoader } from '../icons/icons.ts';
import type { AssetResolver, CanvasFactory, RenderCanvas } from '../render/canvas.ts';

export { findLibraryRoot, loadLibrary, type LoadedLibrary } from './library.ts';

export function nodeCanvasFactory(): CanvasFactory {
  return {
    create: (w, h) => createCanvas(Math.max(1, w), Math.max(1, h)) as unknown as RenderCanvas,
    loadImage: async (src) => (await loadImage(typeof src === 'string' ? src : Buffer.from(src))) as never,
    registerFont: async (data, family) => {
      if (!GlobalFonts.register(Buffer.from(data), family)) throw new Error(`could not register font ${family}`);
    },
  };
}

const FONTS_DIR = fileURLToPath(new URL('../../assets/fonts/', import.meta.url));

/** Reads bundled fonts from app/core/assets/fonts/. */
export const nodeFontResolver: FontFileResolver = async (file) => new Uint8Array(await readFile(FONTS_DIR + file));

/** Resolves library-relative asset paths against a root directory (refuses paths that escape it). */
export function fileAssetResolver(root: string): AssetResolver {
  const base = resolve(root);
  return async (path) => {
    const full = resolve(base, path);
    if (full !== base && !full.startsWith(base + sep)) throw new Error(`asset path escapes the library: ${path}`);
    return new Uint8Array(await readFile(full));
  };
}

const nodeRequire = createRequire(import.meta.url);
/** Reads icon set JSON from node_modules (Node has no bundler JSON imports). Installed when this module loads. */
export const nodeIconJsonLoader: IconJsonLoader = async (set, file) => {
  const path = nodeRequire.resolve(`@iconify-json/${set}/${file}.json`);
  return JSON.parse(await readFile(path, 'utf8'));
};
setIconJsonLoader(nodeIconJsonLoader);
