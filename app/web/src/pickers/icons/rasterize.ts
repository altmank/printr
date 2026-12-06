/** Rasterise an icon the way the printer will see it: rendered at a size in dots, then thresholded to 1 bit. */
import { svgDataUri } from './iconSource';

/** 8 dots per mm on the P1L (203 dpi). */
export const DOTS_PER_MM = 8;

/** Set the root `<svg>`'s width and height so the browser rasterises at `size` instead of scaling a small bitmap. */
export function sizeSvg(svg: string, size: number): string {
  return svg.replace(/<svg\b[^>]*>/, (tag) => {
    const bare = tag.replace(/\s(width|height)="[^"]*"/g, '');
    return bare.replace(/^<svg/, `<svg width="${size}" height="${size}"`);
  });
}

/** Ink coverage of an RGBA pixel, 0..1 (dark and opaque = 1). */
export function inkOf(r: number, g: number, b: number, a: number): number {
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return (1 - luminance) * (a / 255);
}

function loadImage(src: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = src;
  return img.decode().then(() => img);
}

/**
 * The icon as a `size`×`size` 1-bit image: dots in `dotColor`, the rest transparent (put it on paper with CSS).
 * Returns a PNG data URL, or null if the SVG can't be drawn.
 */
export async function rasterizeIcon(svg: string, size: number, dotColor: string): Promise<string | null> {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  try {
    ctx.drawImage(await loadImage(svgDataUri(sizeSvg(svg, size))), 0, 0, size, size);
  } catch {
    return null;
  }
  const image = ctx.getImageData(0, 0, size, size);
  const px = image.data;
  for (let i = 0; i < px.length; i += 4) {
    const on = inkOf(px[i] ?? 0, px[i + 1] ?? 0, px[i + 2] ?? 0, px[i + 3] ?? 0) >= 0.5;
    px[i] = 0;
    px[i + 1] = 0;
    px[i + 2] = 0;
    px[i + 3] = on ? 255 : 0;
  }
  ctx.putImageData(image, 0, 0);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = dotColor;
  ctx.fillRect(0, 0, size, size);
  return canvas.toDataURL('image/png');
}
