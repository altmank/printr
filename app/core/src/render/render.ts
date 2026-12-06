/**
 * Render a template to pixels. One renderer for editor preview, thumbnails and print, so they all match.
 * Print output is always the exact 1-bit bitmap the printer gets; preview is the same dots, upscaled.
 */
import { createBitmap1, type Bitmap1 } from '../bitmap.ts';
import { stickRisk, type StickRisk } from './ink.ts';
import { browserFontResolver, fontFamilyName, loadFonts, resolveFont, type FontFileResolver } from '../fonts/load.ts';
import { DEFAULT_FONT, FALLBACK_FONTS, fontInfo } from '../fonts/registry.ts';
import { layout, type LaidOutElement, type LayoutOptions, type LayoutResult } from '../layout/layout.ts';
import type { FieldValues } from '../schema/fields.ts';
import type { Template } from '../schema/template.ts';
import type { Issue } from '../schema/validate.ts';
import type { AssetResolver, CanvasFactory, RenderCanvas, RenderContext2D } from './canvas.ts';
import { lumaToBitmap1, toBitmap1, toLuma } from './dither.ts';
import type { DrawEnv, LoadedImage } from './env.ts';
import { PAINTERS } from './painters.ts';
import { fitGroupSizes, measureText, textFonts, type TextReport } from './text.ts';

export interface RenderOptions extends Omit<LayoutOptions, 'measureText'> {
  canvasFactory: CanvasFactory;
  /** Resolves library-relative image/SVG paths. Data URIs need no resolver. */
  assets?: AssetResolver;
  /** Reads bundled font files. Default: fetch next to the source (browser/Vite). Node: `nodeFontResolver`. */
  fonts?: FontFileResolver;
  /**
   * `print`: canvas is the 1-bit image at 1 dot = 1 pixel.
   * `preview` (default): the same dots upscaled by `scale`, each dot a crisp square (or smoothed with `smooth`).
   */
  mode?: 'preview' | 'print';
  /**
   * Preview scale (default 2). Dot previews round it to a whole number (crisp squares); `smooth` takes any value
   * from 0.1 to 32, so an editor can render at screen zoom × devicePixelRatio. Ignored in print mode.
   */
  scale?: number;
  /** Preview only: draw anti-aliased grayscale instead of the dot-exact image (a "design view"). */
  smooth?: boolean;
  /** Preview colours (CSS). Default ink `#111`, paper `#fff`. */
  ink?: string;
  paper?: string;
}

export interface RenderResult {
  /** Preview or print canvas, depending on mode. */
  readonly canvas: RenderCanvas;
  /** The exact print image (width 384). Always present. */
  readonly bitmap: Bitmap1;
  readonly layout: LayoutResult;
  /**
   * Per text element id: the size used, real ink bounds and overflow flags of what was printed. Elements with
   * empty text are present with `ink: null`.
   */
  readonly text: ReadonlyMap<string, TextReport>;
  /** Problems drawing elements (path = the element's layout path): data a QR/barcode can't encode, images or icons that didn't load. */
  readonly issues: readonly Issue[];
  /** Full-width black bands in `bitmap`, which may make vinyl labels stick (detection only; see `stickRisk`). */
  readonly stickRisk: StickRisk;
}

function ctx2d(c: RenderCanvas): RenderContext2D {
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('canvas has no 2D context');
  return ctx;
}

/**
 * Every bundled font id the laid-out elements may use (fonts are small; all weights of each id get loaded), and
 * the fallback fonts their text draws from (large, so only those some text needs).
 */
function fontsNeeded(template: Template, els: readonly LaidOutElement[]): { id: string; weight: number }[] {
  const ids = new Set<string>([DEFAULT_FONT]);
  const used = new Set<string>();
  if (template.defaults?.font) ids.add(template.defaults.font);
  for (const el of els) {
    if (el.defaults?.font) ids.add(el.defaults.font);
    if (el.element.type === 'text') {
      if (el.element.font) ids.add(el.element.font);
      for (const id of textFonts(el.element, el.content, el.defaults)) used.add(id);
    }
    if (el.element.type === 'barcode' && el.element.textFont) ids.add(el.element.textFont);
  }
  const out: { id: string; weight: number }[] = [];
  for (const id of ids) {
    const info = fontInfo(id);
    if (info) for (const weight of info.weights) out.push({ id: info.id, weight });
  }
  for (const f of FALLBACK_FONTS) if (used.has(f.id)) out.push({ id: f.id, weight: f.weight });
  return out;
}

const fontFamily = (id: string | undefined, weight: number, italic = false): string => {
  const f = resolveFont(id, weight, italic);
  return fontFamilyName(f.id, f.weight, f.italic);
};

/** Render a template with field values. Loads fonts and images first. */
export async function render(template: Template, values: FieldValues, options: RenderOptions): Promise<RenderResult> {
  const factory = options.canvasFactory;
  const mode = options.mode ?? 'preview';
  const wanted = options.scale ?? 2;
  if (!Number.isFinite(wanted) || wanted <= 0) throw new RangeError(`render: scale must be a positive number, got ${wanted}`);
  const scale = mode === 'print' ? 1 : options.smooth ? Math.min(32, Math.max(0.1, wanted)) : Math.max(1, Math.round(wanted));
  const ink = options.ink ?? '#111';
  const paper = options.paper ?? '#fff';

  const discovery = layout(template, values, { ...options, includeHidden: false });
  await loadFonts(factory, options.fonts ?? browserFontResolver, fontsNeeded(template, discovery.elements));

  const measureCtx = ctx2d(factory.create(1, 1));
  const lay = layout(template, values, {
    ...options,
    includeHidden: false,
    measureText: (el, text, defaults, maxWidth) => measureText(measureCtx, fontFamily, el, text, defaults, maxWidth),
  });
  const { width, height } = lay.media;

  const images = new Map<string, Promise<LoadedImage>>();
  const loadImage = (src: string): Promise<LoadedImage> => {
    let p = images.get(src);
    if (!p) {
      p = src.startsWith('data:')
        ? factory.loadImage(src)
        : options.assets
          ? options.assets(src).then((bytes) => factory.loadImage(bytes))
          : Promise.reject(new Error(`image "${src}": no asset resolver given`));
      images.set(src, p);
    }
    return p;
  };

  const printCanvas = factory.create(width, height);
  const text = new Map<string, TextReport>();
  const issues: Issue[] = [];
  const textSizes = fitGroupSizes(ctx2d(printCanvas), fontFamily, lay.elements);
  await paint(ctx2d(printCanvas), lay, { factory, mode: 'print', scale: 1, ink: '#000', paper: '#fff', loadImage, text, textSizes, issues });
  const rgba = ctx2d(printCanvas).getImageData(0, 0, width, height).data;
  const bitmap = width > 0 && height > 0 ? toBitmap1(rgba, width, height) : createBitmap1(width, height);

  const risk = stickRisk(bitmap);
  if (mode === 'print') return { canvas: printCanvas, bitmap, layout: lay, text, issues, stickRisk: risk };

  const preview = factory.create(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
  const pctx = ctx2d(preview);
  if (options.smooth) {
    pctx.scale(scale, scale);
    await paint(pctx, lay, { factory, mode: 'smooth', scale, ink, paper, loadImage, textSizes });
  } else {
    drawBitmap(pctx, bitmap, scale, 0, 0, ink, paper);
  }
  return { canvas: preview, bitmap, layout: lay, text, issues, stickRisk: risk };
}

interface PaintSetup {
  factory: CanvasFactory;
  mode: 'print' | 'smooth';
  scale: number;
  ink: string;
  paper: string;
  loadImage: (src: string) => Promise<LoadedImage>;
  /** Collects text reports (print pass only). */
  text?: Map<string, TextReport>;
  /** Collects drawing problems (print pass only). */
  issues?: Issue[];
  /** Shared sizes of fit-group members (element id → size). */
  textSizes: ReadonlyMap<string, number>;
}

async function paint(ctx: RenderContext2D, lay: LayoutResult, s: PaintSetup): Promise<void> {
  ctx.save();
  ctx.fillStyle = s.paper;
  ctx.fillRect(0, 0, lay.media.width, lay.media.height);
  ctx.restore();
  const byId = new Map(lay.elements.map((e) => [e.id, e]));
  for (const el of lay.elements) {
    const painter = PAINTERS[el.type];
    if (!painter || !el.visible) continue;
    const env: DrawEnv = {
      ctx, factory: s.factory, media: lay.media, mode: s.mode, scale: s.scale, ink: s.ink, paper: s.paper,
      defaults: el.defaults, fontFamily, loadImage: s.loadImage,
      ditherImage: (img, w, h, o) => ditherImage(s.factory, img, w, h, o, s.mode, s.scale),
      ...(s.text ? { reportText: (id: string, r: TextReport) => void s.text!.set(id, r) } : {}),
      textSize: (id: string) => s.textSizes.get(id),
      ...(s.issues ? { warn: (message: string) => void s.issues!.push({ path: el.path, message, severity: 'warning' }) } : {}),
    };
    ctx.save();
    for (const aid of el.ancestors) {
      const a = byId.get(aid);
      if (a?.rotation) rotateAbout(ctx, a.box, a.rotation);
    }
    if (el.rotation) rotateAbout(ctx, el.box, el.rotation);
    ctx.fillStyle = s.ink;
    ctx.strokeStyle = s.ink;
    await painter(env, el);
    ctx.restore();
  }
}

function rotateAbout(ctx: RenderContext2D, b: { x: number; y: number; w: number; h: number }, deg: number): void {
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  ctx.translate(cx, cy);
  ctx.rotate((deg * Math.PI) / 180);
  ctx.translate(-cx, -cy);
}

function ditherImage(
  factory: CanvasFactory, img: LoadedImage, w: number, h: number,
  o: Parameters<DrawEnv['ditherImage']>[3], mode: 'print' | 'smooth', scale = 1,
): LoadedImage {
  // Smooth previews keep grey levels at screen resolution; print is exactly one pixel per dot.
  const k = mode === 'smooth' ? Math.max(1, scale) : 1;
  const W = Math.max(1, Math.round(w * k));
  const H = Math.max(1, Math.round(h * k));
  const c = factory.create(W, H);
  const ctx = ctx2d(c);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, W, H);
  ctx.imageSmoothingEnabled = true;
  const cr = o.crop ?? { x: 0, y: 0, w: 1, h: 1 };
  ctx.drawImage(img, cr.x * img.width, cr.y * img.height, cr.w * img.width, cr.h * img.height, 0, 0, W, H);
  const data = ctx.getImageData(0, 0, W, H);
  const luma = toLuma(data.data, W, H, o);
  if (mode === 'print') {
    const bm = lumaToBitmap1(luma, W, H, o);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const v = (bm.data[y * bm.stride + (x >> 3)]! >> (7 - (x & 7))) & 1 ? 0 : 255;
        const i = (y * W + x) * 4;
        data.data[i] = data.data[i + 1] = data.data[i + 2] = v;
        data.data[i + 3] = v === 0 ? 255 : 0;
      }
    }
  } else {
    for (let i = 0; i < W * H; i++) {
      const v = luma[i]!;
      data.data[i * 4] = data.data[i * 4 + 1] = data.data[i * 4 + 2] = 0;
      data.data[i * 4 + 3] = 255 - v;
    }
  }
  ctx.putImageData(data, 0, 0);
  return c as unknown as LoadedImage;
}

/**
 * Draw a 1-bit bitmap into a 2D context at an integer scale (each dot a crisp square). For editor canvases:
 * render once, then blit at any zoom.
 */
export function drawBitmap(ctx: RenderContext2D, bitmap: Bitmap1, scale = 1, x = 0, y = 0, ink = '#111', paper = '#fff'): void {
  ctx.fillStyle = paper;
  ctx.fillRect(x, y, bitmap.width * scale, bitmap.height * scale);
  ctx.fillStyle = ink;
  for (let row = 0; row < bitmap.height; row++) {
    let run = -1;
    for (let col = 0; col <= bitmap.width; col++) {
      const on = col < bitmap.width && ((bitmap.data[row * bitmap.stride + (col >> 3)]! >> (7 - (col & 7))) & 1) === 1;
      if (on && run < 0) run = col;
      else if (!on && run >= 0) {
        ctx.fillRect(x + run * scale, y + row * scale, (col - run) * scale, scale);
        run = -1;
      }
    }
  }
}
