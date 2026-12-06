/**
 * Shared paint helpers for painters: paths, fills (solid and 1-bit patterns), strokes snapped to dots.
 * `radii` and `roundRectPath` are a stable API the text and icon painters use.
 */
import type { Box } from '../layout/layout.ts';
import type { Color, Fill, Radius, StrokeStyle } from '../schema/common.ts';
import type { Defaults } from '../schema/template.ts';
import type { CanvasFactory, RenderCanvas, RenderContext2D } from './canvas.ts';
import { bayerThreshold } from './dither.ts';
import type { DrawEnv } from './env.ts';

/** Per-corner radii [tl, tr, br, bl] clamped to the box. */
export function radii(radius: Radius | undefined, w: number, h: number): [number, number, number, number] {
  const max = Math.min(w, h) / 2;
  if (radius === undefined) return [0, 0, 0, 0];
  if (radius === 'pill') return [max, max, max, max];
  const r = typeof radius === 'number' ? [radius, radius, radius, radius] : radius;
  return r.map((v) => Math.max(0, Math.min(v, max))) as [number, number, number, number];
}

/** Begin a new path: a rectangle with optional rounded corners. */
export function roundRectPath(ctx: RenderContext2D, x: number, y: number, w: number, h: number, radius?: Radius): void {
  const [tl, tr, br, bl] = radii(radius, w, h);
  ctx.beginPath();
  ctx.moveTo(x + tl, y);
  ctx.lineTo(x + w - tr, y);
  if (tr) ctx.arcTo(x + w, y, x + w, y + tr, tr);
  ctx.lineTo(x + w, y + h - br);
  if (br) ctx.arcTo(x + w, y + h, x + w - br, y + h, br);
  ctx.lineTo(x + bl, y + h);
  if (bl) ctx.arcTo(x, y + h, x, y + h - bl, bl);
  ctx.lineTo(x, y + tl);
  if (tl) ctx.arcTo(x, y, x + tl, y, tl);
  ctx.closePath();
}

/** Round a box to whole dots (edges, not size), so strokes and fills land on the dot grid. */
export function snapBox(b: Box): Box {
  const x = Math.round(b.x);
  const y = Math.round(b.y);
  return { x, y, w: Math.round(b.x + b.w) - x, h: Math.round(b.y + b.h) - y };
}

// ---------- fills ----------

interface Tile { w: number; h: number; ink: (x: number, y: number) => boolean }

const mod = (a: number, n: number): number => ((a % n) + n) % n;
const dots = (v: number | undefined, d: number): number => Math.max(1, Math.round(v ?? d));

/** Stripes at `angle` degrees (0 = horizontal, 45 = rising `/`), `width` ink + `gap` paper measured across them. */
function stripes(angle: number, width: number, gap: number, media: { width: number; height: number }): Tile {
  const a = mod(Math.round(angle * 1000) / 1000, 180);
  const p = width + gap;
  if (a === 0) return { w: 1, h: p, ink: (_x, y) => y % p < width };
  if (a === 90) return { w: p, h: 1, ink: (x) => x % p < width };
  if (a === 45 || a === 135) {
    const q = Math.round(p * Math.SQRT2);
    const k = Math.max(1, Math.round(width * Math.SQRT2));
    return { w: q, h: q, ink: a === 45 ? (x, y) => (x + y) % q < k : (x, y) => mod(x - y, q) < k };
  }
  // Any other angle: one label-sized tile computed per dot, so there is no seam on the label.
  const r = (a * Math.PI) / 180;
  const s = Math.sin(r);
  const c = Math.cos(r);
  return { w: media.width, h: media.height, ink: (x, y) => mod((x + 0.5) * s + (y + 0.5) * c, p) < width };
}

function union(a: Tile, b: Tile): Tile {
  return { w: Math.max(a.w, b.w), h: Math.max(a.h, b.h), ink: (x, y) => a.ink(x % a.w, y % a.h) || b.ink(x % b.w, y % b.h) };
}

/** Staggered (half-drop) dots: `width`-dot dots, round from 3 dots up, `gap` apart. */
function dotGrid(width: number, gap: number): Tile {
  const p = width + gap;
  const c = width / 2;
  return {
    w: p, h: 2 * p,
    ink: (x, y) => {
      const xx = mod(x - (y >= p ? Math.floor(p / 2) : 0), p);
      const yy = y % p;
      if (xx >= width || yy >= width) return false;
      return width < 3 || (xx + 0.5 - c) ** 2 + (yy + 0.5 - c) ** 2 <= c * c;
    },
  };
}

function checker(cell: number): Tile {
  return { w: 2 * cell, h: 2 * cell, ink: (x, y) => (Math.floor(x / cell) + Math.floor(y / cell)) % 2 === 0 };
}

const NAMED: Record<string, { pattern: 'hatch' | 'crosshatch' | 'dots' | 'stripes' | 'checker'; width?: number; gap?: number; angle?: number }> = {
  hatch: { pattern: 'hatch' },
  'hatch-reverse': { pattern: 'hatch', angle: -45 },
  crosshatch: { pattern: 'crosshatch', width: 1, gap: 5 },
  dots: { pattern: 'dots', width: 2, gap: 3 },
  'stripes-h': { pattern: 'stripes', angle: 0 },
  'stripes-v': { pattern: 'stripes', angle: 90 },
  checker: { pattern: 'checker' },
};

/** The 1-bit tile of a gray or pattern fill. Defaults: width 2, gap 4, angle 45 (stripes: 0), checker cell 4. */
function tileFor(fill: Exclude<Fill, 'none' | 'black' | 'white'>, media: { width: number; height: number }): Tile {
  if (typeof fill === 'string' && fill.startsWith('gray')) {
    const t = (Number(fill.slice(4)) / 100) * 255;
    return { w: 8, h: 8, ink: (x, y) => bayerThreshold(x, y) < t };
  }
  const f = typeof fill === 'string' ? NAMED[fill]! : fill;
  const w = dots(f.width, 2);
  const g = dots(f.gap, 4);
  switch (f.pattern) {
    case 'dots': return dotGrid(w, g);
    case 'checker': return checker(dots(f.width, 4));
    case 'stripes': return stripes(f.angle ?? 0, w, g, media);
    case 'hatch': return stripes(f.angle ?? 45, w, g, media);
    case 'crosshatch': return union(stripes(f.angle ?? 45, w, g, media), stripes((f.angle ?? 45) + 90, w, g, media));
  }
}

const tiles = new WeakMap<CanvasFactory, Map<string, RenderCanvas>>();

/** Cached opaque tile canvas (paper with ink dots) for a pattern fill, per canvas factory. */
function tileCanvas(env: DrawEnv, fill: Exclude<Fill, 'none' | 'black' | 'white'>): RenderCanvas {
  let cache = tiles.get(env.factory);
  if (!cache) tiles.set(env.factory, (cache = new Map()));
  const key = `${JSON.stringify(fill)}|${env.media.width}x${env.media.height}|${env.ink}|${env.paper}`;
  let c = cache.get(key);
  if (!c) {
    const t = tileFor(fill, env.media);
    c = env.factory.create(t.w, t.h);
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = env.paper;
    ctx.fillRect(0, 0, t.w, t.h);
    ctx.fillStyle = env.ink;
    for (let y = 0; y < t.h; y++) {
      let run = -1;
      for (let x = 0; x <= t.w; x++) {
        const on = x < t.w && t.ink(x, y);
        if (on && run < 0) run = x;
        else if (!on && run >= 0) {
          ctx.fillRect(run, y, x - run, 1);
          run = -1;
        }
      }
    }
    cache.set(key, c);
  }
  return c;
}

/**
 * Canvas fill style for a Fill, or undefined for `none`. Patterns are anchored to the label origin (user space),
 * so neighbouring gray fills line up.
 */
export function fillStyle(env: DrawEnv, fill: Fill | undefined): string | CanvasPattern | undefined {
  if (fill === undefined || fill === 'none') return undefined;
  if (fill === 'black') return env.ink;
  if (fill === 'white') return env.paper;
  return env.ctx.createPattern(tileCanvas(env, fill) as unknown as CanvasImageSource, 'repeat') ?? env.ink;
}

/** Fill the current path. `white` paints paper (knock-out). */
export function fillPath(env: DrawEnv, fill: Fill | undefined): void {
  const style = fillStyle(env, fill);
  if (!style) return;
  const { ctx } = env;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = style;
  ctx.fill();
  ctx.restore();
}

// ---------- strokes ----------

export interface Stroke {
  /** Whole dots; 0 = no stroke. */
  readonly width: number;
  readonly style: StrokeStyle;
  readonly color: Color;
  /** Gap between the lines of a `double` stroke, whole dots. */
  readonly gap: number;
}

/** An element's stroke: `el.stroke ?? defaults.stroke ?? fallback`, snapped to whole dots. */
export function resolveStroke(
  el: { stroke?: number; strokeStyle?: StrokeStyle; strokeColor?: Color; strokeGap?: number },
  defaults: Defaults | undefined, fallback: number,
): Stroke {
  const w = el.stroke ?? defaults?.stroke ?? fallback;
  const width = w > 0 ? Math.max(1, Math.round(w)) : 0;
  return {
    width,
    style: el.strokeStyle ?? defaults?.strokeStyle ?? 'solid',
    color: el.strokeColor ?? 'black',
    gap: dots(el.strokeGap, width),
  };
}

/**
 * Dash array (whole dots, for butt caps) and forced cap of a style at width `w`.
 * dashed 3w/2w, dotted w/2w (round dots from 3 dots up), dash-dot 4w/2w/w/2w, custom arrays as given.
 */
export function dashFor(style: StrokeStyle, w: number): { dash: number[]; cap?: CanvasLineCap } {
  if (Array.isArray(style)) return { dash: style.map((v) => dots(v, 1)) };
  switch (style) {
    case 'dashed': return { dash: [3 * w, 2 * w] };
    case 'dotted': return { dash: [w, 2 * w], cap: w >= 3 ? 'round' : 'butt' };
    case 'dash-dot': return { dash: [4 * w, 2 * w, w, 2 * w], cap: 'butt' };
    default: return { dash: [] };
  }
}

/**
 * Stroke a path. `build(offset)` begins the path, moved by `offset` dots: inward for closed shapes, sideways for a
 * line. `inside`: the whole stroke lies inside the outline (closed shapes); otherwise it is centred (lines).
 * `double` draws two lines of `width` with `gap` between them. Callers pass whole-dot geometry; odd widths then land
 * on dot centres by themselves.
 */
export function strokePath(env: DrawEnv, s: Stroke, build: (offset: number) => void, opts: { inside?: boolean; cap?: CanvasLineCap } = {}): void {
  const w = s.width;
  if (w <= 0) return;
  const { ctx } = env;
  const d = dashFor(s.style, w);
  const cap = d.cap ?? opts.cap ?? 'butt';
  // Caps add w/2 to each end of a dash: shorten dashes and widen gaps to keep the period.
  const dash = cap === 'butt' ? d.dash : d.dash.map((v, i) => (i % 2 ? v + w : Math.max(0, v - w)));
  const span = w + s.gap;
  const offsets = s.style === 'double' ? (opts.inside ? [w / 2, w / 2 + span] : [-span / 2, span / 2]) : [opts.inside ? w / 2 : 0];
  ctx.save();
  ctx.strokeStyle = s.color === 'white' ? env.paper : env.ink;
  ctx.lineWidth = w;
  ctx.lineCap = cap;
  ctx.lineJoin = 'miter';
  ctx.miterLimit = 20;
  ctx.setLineDash(dash);
  for (const o of offsets) {
    build(o);
    ctx.stroke();
  }
  ctx.restore();
}
