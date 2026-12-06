/** Browser-side image plumbing for the importer: decode + downscale, rotate, crop-and-scale, and 1-bit drawing. */
import { downscaleSize, MAX_SOURCE_SIDE, type Rect, type Size, type Turns } from './crop';

export type ImageSource = ImageBitmap | HTMLCanvasElement;

export type DecodeErrorKind = 'not-image' | 'decode-failed';

export class ImageDecodeError extends Error {
  readonly kind: DecodeErrorKind;
  constructor(kind: DecodeErrorKind, message: string) {
    super(message);
    this.name = 'ImageDecodeError';
    this.kind = kind;
  }
}

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|avif|bmp|svg|ico)$/i;

/** True when the MIME type or file name says image. Unknown types ('' from some pickers) count as maybe. */
export function looksLikeImage(type: string, name = ''): boolean {
  if (type) return type.startsWith('image/');
  return name === '' || IMAGE_EXT.test(name);
}

/** Decodes a blob (EXIF orientation applied) with the longest side capped at MAX_SOURCE_SIDE. */
export async function decodeImage(blob: Blob, name = ''): Promise<ImageBitmap> {
  if (!looksLikeImage(blob.type, name)) throw new ImageDecodeError('not-image', `not an image: ${blob.type || name}`);
  let full: ImageBitmap;
  try {
    full = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  } catch {
    // SVG (and a few others) only decode through <img>
    full = await decodeViaImg(blob);
  }
  const { w, h } = downscaleSize(full.width, full.height);
  if (w === full.width && h === full.height) return full;
  try {
    return await createImageBitmap(full, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' });
  } finally {
    full.close();
  }
}

async function decodeViaImg(blob: Blob): Promise<ImageBitmap> {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    // SVGs without width/height report 0: give them a workable size
    const w = img.naturalWidth || MAX_SOURCE_SIDE / 2;
    const h = img.naturalHeight || MAX_SOURCE_SIDE / 2;
    return await createImageBitmap(img, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' });
  } catch (err) {
    throw new ImageDecodeError('decode-failed', err instanceof Error ? err.message : String(err));
  } finally {
    URL.revokeObjectURL(url);
  }
}

function canvas2d(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('canvas 2D unavailable');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  return [c, ctx];
}

/** The source turned by `t` quarter turns clockwise. */
export function rotateImage(src: ImageSource, t: Turns): HTMLCanvasElement {
  const swap = t % 2 === 1;
  const [c, ctx] = canvas2d(swap ? src.height : src.width, swap ? src.width : src.height);
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((t * Math.PI) / 2);
  ctx.drawImage(src, -src.width / 2, -src.height / 2);
  return c;
}

/** Draws `crop` of `src` scaled into a fresh `size` canvas. */
export function cropImage(src: ImageSource, crop: Rect, size: Size): HTMLCanvasElement {
  const [c, ctx] = canvas2d(size.w, size.h);
  ctx.drawImage(src, crop.x, crop.y, crop.w, crop.h, 0, 0, size.w, size.h);
  return c;
}

/** RGBA bytes of `src` scaled to `size`. */
export function scaledRgba(src: ImageSource, size: Size): Uint8ClampedArray {
  const [, ctx] = canvas2d(size.w, size.h);
  ctx.drawImage(src, 0, 0, size.w, size.h);
  return ctx.getImageData(0, 0, size.w, size.h).data;
}

export interface PackedBitmap {
  width: number;
  height: number;
  stride: number;
  data: Uint8Array;
}

/** Paints a packed 1-bit bitmap (MSB first, 1 = black) into a canvas: dots in the `--dot` token, paper transparent. */
export function paintBitmap(canvas: HTMLCanvasElement, bm: PackedBitmap): void {
  canvas.width = bm.width;
  canvas.height = bm.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const img = ctx.createImageData(bm.width, bm.height);
  const px = img.data;
  for (let y = 0; y < bm.height; y++) {
    const row = y * bm.stride;
    for (let x = 0; x < bm.width; x++) {
      if ((bm.data[row + (x >> 3)]! >> (7 - (x & 7))) & 1) px[(y * bm.width + x) * 4 + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = getComputedStyle(canvas).getPropertyValue('--dot').trim() || 'black';
  ctx.fillRect(0, 0, bm.width, bm.height);
  ctx.globalCompositeOperation = 'source-over';
}
