/**
 * What element painters get. Painters draw one laid-out element into `env.ctx`, whose transform is already set:
 * 1 unit = 1 dot, origin at the label's top-left, ancestor and own rotations applied.
 * Ink is `env.ink` (black) and knock-out is `env.paper` (white). In print mode the canvas is thresholded at 128
 * afterwards, so painters must keep everything they want as gray (fills, images) already 1-bit: use
 * `pattern()` for gray fills and `env.ditherImage()` for images.
 */
import type { LaidOutElement } from '../layout/layout.ts';
import type { MediaInfo } from '../schema/media.ts';
import type { Defaults } from '../schema/template.ts';
import type { CanvasFactory, DrawableImage, RenderContext2D } from './canvas.ts';
import type { DitherOptions } from './dither.ts';

import type { TextReport } from './text.ts';

export type LoadedImage = DrawableImage & { readonly width: number; readonly height: number };

export interface DrawEnv {
  readonly ctx: RenderContext2D;
  readonly factory: CanvasFactory;
  readonly media: MediaInfo;
  /** `print` (1-bit result) or `smooth` (anti-aliased grayscale preview). */
  readonly mode: 'print' | 'smooth';
  /** Pixels per dot of the target canvas (1 in print mode). Use it to keep hairlines and patterns crisp. */
  readonly scale: number;
  readonly ink: string;
  readonly paper: string;
  /** Template (or component) defaults for this element. */
  readonly defaults: Defaults | undefined;
  /** CSS font-family of a bundled font at a weight (already loaded). Unknown ids fall back to the default font. */
  fontFamily(id: string | undefined, weight: number, italic?: boolean): string;
  /** Load an image by `src` (data URI or library-relative path). Cached per render. */
  loadImage(src: string): Promise<LoadedImage>;
  /**
   * Scale `img` to w×h dots and dither it to pure black/white (print mode), or just scale it (smooth mode).
   * Returns something drawImage can place at (x, y, w, h) with smoothing off.
   */
  ditherImage(img: LoadedImage, w: number, h: number, options: DitherOptions & { crop?: { x: number; y: number; w: number; h: number } }): LoadedImage;
  /** Text painters report what they drew (collected into `RenderResult.text` from the print pass). */
  reportText?(id: string, report: TextReport): void;
  /** Report a problem drawing an element (bad QR/barcode data, image or icon that can't load). Print pass only. */
  warn?(message: string): void;
  /** Size a text element must use (its `fitGroup`'s shared size), if any. */
  textSize?(id: string): number | undefined;
}

/** Draws one element. Group and component elements have no painter of their own (their children are laid out). */
export type Painter = (env: DrawEnv, el: LaidOutElement) => void | Promise<void>;
