/**
 * Images and icons. Both end as pure 1-bit pixels from `env.ditherImage` at their final dot size, drawn with
 * smoothing off at whole-dot positions. SVG (icons, SVG data URIs) is rasterised at that size, never upscaled.
 */
import { getIconSvg } from '../icons/icons.ts';
import { shrink, type Box } from '../layout/layout.ts';
import type { IconElement, ImageElement } from '../schema/elements.ts';
import type { DrawEnv, LoadedImage, Painter } from './env.ts';
import { roundRectPath } from './paint.ts';

const isSvg = (src: string): boolean => /^data:image\/svg/i.test(src) || /\.svg(\?|#|$)/i.test(src);

function svgDataUri(svg: string): string {
  const bytes = new TextEncoder().encode(svg);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:image/svg+xml;base64,${btoa(bin)}`;
}

/** SVG text of a `data:image/svg+xml` URI (base64 or URL-encoded), or null. */
function svgFromDataUri(src: string): string | null {
  const m = /^data:image\/svg\+xml(;[^,]*)?,(.*)$/is.exec(src);
  if (!m) return null;
  try {
    if (!/;base64/i.test(m[1] ?? '')) return decodeURIComponent(m[2]!);
    return new TextDecoder().decode(Uint8Array.from(atob(m[2]!), (c) => c.charCodeAt(0)));
  } catch {
    return null;
  }
}

/** Set the root `<svg>`'s pixel size (adding a viewBox from its old size if it has none). Null if it can't scale. */
function sizeSvg(svg: string, w: number, h: number): string | null {
  const root = /<svg\b[^>]*>/i.exec(svg);
  if (!root) return null;
  let tag = root[0];
  if (!/\sviewBox=/i.test(tag)) {
    const ow = parseFloat(/\swidth=["']?([\d.]+)/i.exec(tag)?.[1] ?? '');
    const oh = parseFloat(/\sheight=["']?([\d.]+)/i.exec(tag)?.[1] ?? '');
    if (!(ow > 0 && oh > 0)) return null;
    tag = tag.replace(/^<svg/i, `<svg viewBox="0 0 ${ow} ${oh}"`);
  }
  tag = tag.replace(/\s(width|height|preserveAspectRatio)=("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/^<svg/i, `<svg width="${w}" height="${h}" preserveAspectRatio="none"`);
  return svg.slice(0, root.index) + tag + svg.slice(root.index + root[0].length);
}

/** Pixels per dot to rasterise vectors at: 1 for print, the preview scale for smooth previews. */
const rasterScale = (env: DrawEnv): number => (env.mode === 'smooth' ? Math.max(1, env.scale) : 1);

const loadSvgAt = async (env: DrawEnv, svg: string, w: number, h: number): Promise<LoadedImage | null> => {
  const sized = sizeSvg(svg, Math.max(1, w), Math.max(1, h));
  return sized ? (env.factory.loadImage(svgDataUri(sized)) as Promise<LoadedImage>) : null;
};

/** Draw a 1-bit (or smooth) image at whole-dot coordinates, optionally recoloured (e.g. paper for knock-out). */
/** Draw `img` into the w×h dot box at (x, y) (smooth previews hand in a sharper, larger raster), tinted `color`. */
function place(env: DrawEnv, img: LoadedImage, x: number, y: number, w: number, h: number, color?: string): void {
  const { ctx } = env;
  let out: LoadedImage = img;
  if (color) {
    const c = env.factory.create(img.width, img.height);
    const cx = c.getContext('2d')!;
    cx.drawImage(img, 0, 0);
    cx.globalCompositeOperation = 'source-in';
    cx.fillStyle = color;
    cx.fillRect(0, 0, img.width, img.height);
    out = c as unknown as LoadedImage;
  }
  ctx.imageSmoothingEnabled = env.mode === 'smooth';
  ctx.drawImage(out, Math.round(x), Math.round(y), w, h);
}

export const paintImage: Painter = async (env, el) => {
  const e = el.element as ImageElement;
  const src = el.content ?? e.src;
  let img: LoadedImage;
  try {
    img = await env.loadImage(src);
  } catch (err) {
    env.warn?.(`image "${src.startsWith('data:') ? `${src.slice(0, 30)}…` : src}" didn't load: ${(err as Error).message}`);
    return;
  }
  const b = el.box;
  const c0 = e.crop ?? { x: 0, y: 0, w: 1, h: 1 };
  const crop = { x: c0.x, y: c0.y, w: Math.max(1e-6, Math.min(c0.w, 1 - c0.x)), h: Math.max(1e-6, Math.min(c0.h, 1 - c0.y)) };
  const sw = img.width * crop.w;
  const sh = img.height * crop.h;
  if (!(sw > 0 && sh > 0 && b.w > 0 && b.h > 0)) return;
  const fit = e.fit ?? 'contain';
  let dw = b.w;
  let dh = b.h;
  if (fit === 'contain') {
    const s = Math.min(b.w / sw, b.h / sh);
    dw = sw * s;
    dh = sh * s;
  } else if (fit === 'cover') {
    // Crop the source further to the visible part, so the dithered image is exactly the box.
    const s = Math.max(b.w / sw, b.h / sh);
    const vw = (b.w / s / sw) * crop.w;
    const vh = (b.h / s / sh) * crop.h;
    crop.x += (crop.w - vw) / 2;
    crop.y += (crop.h - vh) / 2;
    crop.w = vw;
    crop.h = vh;
  }
  dw = Math.max(1, Math.round(dw));
  dh = Math.max(1, Math.round(dh));
  const svg = svgFromDataUri(src);
  const k = rasterScale(env);
  if (svg) img = (await loadSvgAt(env, svg, Math.round((dw * k) / crop.w), Math.round((dh * k) / crop.h))) ?? img;
  const out = env.ditherImage(img, dw, dh, {
    dither: e.dither ?? (isSvg(src) ? 'threshold' : 'atkinson'),
    threshold: e.threshold, brightness: e.brightness, contrast: e.contrast, invert: e.invert, crop,
  });
  place(env, out, b.x + (b.w - dw) / 2, b.y + (b.h - dh) / 2, dw, dh);
};

export const paintIcon: Painter = async (env, el) => {
  const e = el.element as IconElement;
  const id = el.content ?? e.icon; // layout fills placeholders like `{icon}`
  const inner: Box = shrink(el.box, e.padding);
  const base = id ? await getIconSvg(id, { strokeWidth: e.strokeWidth }) : null;
  if (id && !base) env.warn?.(`unknown icon "${id}"`);
  if (!base || inner.w < 1 || inner.h < 1) return;
  const vb = /viewBox="[\d.-]+ [\d.-]+ ([\d.]+) ([\d.]+)"/.exec(base);
  const iw = Number(vb?.[1] ?? 24);
  const ih = Number(vb?.[2] ?? 24);
  const s = Math.min(inner.w / iw, inner.h / ih);
  const dw = Math.max(1, Math.round(iw * s));
  const dh = Math.max(1, Math.round(ih * s));
  const k = rasterScale(env);
  const svg = await getIconSvg(id, { strokeWidth: e.strokeWidth, width: Math.round(dw * k), height: Math.round(dh * k) });
  if (!svg) return;
  let raster: LoadedImage;
  try {
    raster = await env.factory.loadImage(svgDataUri(svg)) as LoadedImage;
  } catch (err) {
    env.warn?.(`icon "${id}" didn't load: ${(err as Error).message}`);
    return;
  }
  const { ctx } = env;
  if (e.invert) {
    const b = el.box;
    roundRectPath(ctx, b.x, b.y, b.w, b.h, e.radius);
    ctx.fillStyle = env.ink;
    ctx.fill();
  }
  const out = env.ditherImage(raster, dw, dh, { dither: 'threshold' });
  place(env, out, inner.x + (inner.w - dw) / 2, inner.y + (inner.h - dh) / 2, dw, dh, e.invert || e.color === 'white' ? env.paper : env.ink);
};
