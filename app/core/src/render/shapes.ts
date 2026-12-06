/**
 * Painters for rect, ellipse, line and the preset shapes. Strokes of closed shapes lie inside the element box
 * (the box is the outer footprint); geometry is snapped to whole dots so 1-bit output is crisp.
 */
import type { Box } from '../layout/layout.ts';
import type { Fill } from '../schema/common.ts';
import type { ArrowHead, EllipseElement, LineElement, RectElement, ShapeElement } from '../schema/elements.ts';
import type { DrawEnv, Painter } from './env.ts';
import { fillPath, radii, resolveStroke, roundRectPath, snapBox, strokePath, type Stroke } from './paint.ts';

type Pt = readonly [number, number];
type Closed = Pick<RectElement, 'fill' | 'stroke' | 'strokeStyle' | 'strokeColor' | 'strokeGap'>;

/** Stroke default: 0 when a fill is set, else 2 (so an empty element is never invisible). */
const strokeOf = (env: DrawEnv, el: Closed): Stroke => resolveStroke(el, env.defaults, el.fill && el.fill !== 'none' ? 0 : 2);

/** Fill the outline, then stroke it inside. `outline(offset)` begins the path inset by `offset`. */
function paintClosed(env: DrawEnv, el: Closed, outline: (offset: number) => void): void {
  outline(0);
  fillPath(env, el.fill);
  strokePath(env, strokeOf(env, el), outline, { inside: true });
}

export const paintRect: Painter = (env, laid) => {
  const el = laid.element as RectElement;
  const { x, y, w, h } = snapBox(laid.box);
  const r = radii(el.radius, w, h);
  const outline = (o: number) => roundRectPath(env.ctx, x + o, y + o, w - 2 * o, h - 2 * o, r.map((v) => Math.max(0, v - o)) as [number, number, number, number]);
  if (!el.sides) return paintClosed(env, el, outline);
  outline(0);
  fillPath(env, el.fill);
  const seg = (x1: number, y1: number, x2: number, y2: number) => {
    env.ctx.beginPath();
    env.ctx.moveTo(x1, y1);
    env.ctx.lineTo(x2, y2);
  };
  const s = strokeOf(env, el);
  for (const side of el.sides) {
    strokePath(env, s, (o) => {
      if (side === 'top') seg(x, y + o, x + w, y + o);
      else if (side === 'bottom') seg(x, y + h - o, x + w, y + h - o);
      else if (side === 'left') seg(x + o, y, x + o, y + h);
      else seg(x + w - o, y, x + w - o, y + h);
    }, { inside: true });
  }
};

export const paintEllipse: Painter = (env, laid) => {
  const el = laid.element as EllipseElement;
  const { x, y, w, h } = snapBox(laid.box);
  paintClosed(env, el, (o) => {
    env.ctx.beginPath();
    env.ctx.ellipse(x + w / 2, y + h / 2, Math.max(0, w / 2 - o), Math.max(0, h / 2 - o), 0, 0, 2 * Math.PI);
  });
};

// ---------- line ----------

export const paintLine: Painter = (env, laid) => {
  const el = laid.element as LineElement;
  const s = resolveStroke(el, env.defaults, 2);
  const w = s.width;
  if (!w) return;
  // Layout's box is the endpoints' bounds padded by the unrounded stroke / 2: recover the origin from it.
  const s0 = el.stroke ?? env.defaults?.stroke ?? 2;
  const ox = laid.box.x + s0 / 2 - Math.min(el.x1, el.x2);
  const oy = laid.box.y + s0 / 2 - Math.min(el.y1, el.y2);
  const cap = el.cap ?? 'butt';
  // Across the line: the centre sits so the stroke covers whole dots. Along it: butt ends on dot edges.
  const across = (v: number) => Math.round(v - w / 2) + w / 2;
  const along = cap === 'butt' ? Math.round : across;
  const horiz = el.y1 === el.y2;
  const vert = el.x1 === el.x2;
  const a: Pt = [(vert ? across : along)(ox + el.x1), (horiz ? across : along)(oy + el.y1)];
  const b: Pt = [(vert ? across : along)(ox + el.x2), (horiz ? across : along)(oy + el.y2)];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const u: Pt = len ? [(b[0] - a[0]) / len, (b[1] - a[1]) / len] : [1, 0];
  const size = el.arrowSize ?? Math.max(8, 4 * w);
  const start = el.arrowStart ?? 'none';
  const end = el.arrowEnd ?? 'none';
  const t0 = trim(start, size, w);
  const t1 = trim(end, size, w);
  if (t0 + t1 < len) {
    const p: Pt = [a[0] + u[0] * t0, a[1] + u[1] * t0];
    const q: Pt = [b[0] - u[0] * t1, b[1] - u[1] * t1];
    strokePath(env, s, (o) => {
      env.ctx.beginPath();
      env.ctx.moveTo(p[0] - u[1] * o, p[1] + u[0] * o);
      env.ctx.lineTo(q[0] - u[1] * o, q[1] + u[0] * o);
    }, { cap });
  }
  head(env, start, a, [-u[0], -u[1]], size, w, s);
  head(env, end, b, u, size, w, s);
};

/** Half-angle of the arrowheads: head half-width = size / 2. */
const HALF = Math.atan(0.5);

/** How far the shaft stops short of the tip, so it never pokes through the head. */
function trim(kind: ArrowHead, size: number, w: number): number {
  switch (kind) {
    case 'triangle': return size * 0.7;
    case 'arrow': return size * 0.5;
    case 'open': return w / 2 / Math.sin(HALF);
    case 'dot': return dotRadius(size, w);
    case 'bar': return w / 2;
    default: return 0;
  }
}

const dotRadius = (size: number, w: number): number => Math.max(w, size * 0.35);

/** Draw an arrowhead with its tip at `tip`, pointing along unit vector `u`. */
function head(env: DrawEnv, kind: ArrowHead, tip: Pt, u: Pt, size: number, w: number, s: Stroke): void {
  if (kind === 'none') return;
  const { ctx } = env;
  // Point at `along` back from the tip and `side` to the left of the axis.
  const at = (along: number, side: number, from: Pt = tip): Pt => [from[0] - u[0] * along - u[1] * side, from[1] - u[1] * along + u[0] * side];
  ctx.save();
  ctx.fillStyle = ctx.strokeStyle = s.color === 'white' ? env.paper : env.ink;
  ctx.beginPath();
  if (kind === 'open') {
    const v = at(trim('open', size, w), 0);
    poly(ctx, [at(size, size / 2, v), v, at(size, -size / 2, v)], false);
    ctx.lineWidth = w;
    ctx.lineJoin = 'miter';
    ctx.lineCap = 'butt';
    ctx.stroke();
  } else {
    if (kind === 'dot') {
      const c = at(dotRadius(size, w), 0);
      ctx.arc(c[0], c[1], dotRadius(size, w), 0, 2 * Math.PI);
    } else if (kind === 'bar') poly(ctx, [at(0, size / 2), at(0, -size / 2), at(w, -size / 2), at(w, size / 2)]);
    else if (kind === 'triangle') poly(ctx, [tip, at(size, size / 2), at(size, -size / 2)]);
    else poly(ctx, [tip, at(size, size / 2), at(size * 0.65, 0), at(size, -size / 2)]);
    ctx.fill();
  }
  ctx.restore();
}

function poly(ctx: DrawEnv['ctx'], pts: readonly Pt[], close = true): void {
  pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
  if (close) ctx.closePath();
}

// ---------- preset shapes ----------

/** Regular polygon or star points around the origin; first vertex straight up. */
function radial(n: number, start: number, inner?: number): Pt[] {
  const k = inner === undefined ? n : 2 * n;
  return Array.from({ length: k }, (_, i) => {
    const r = inner !== undefined && i % 2 ? inner : 1;
    const t = start + (i * 2 * Math.PI) / k;
    return [r * Math.cos(t), r * Math.sin(t)] as const;
  });
}

/** Scale points uniformly to fit the box, centred. */
function fit(pts: readonly Pt[], b: Box): Pt[] {
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const k = Math.min(b.w / (x1 - x0), b.h / (y1 - y0));
  const dx = b.x + (b.w - (x1 - x0) * k) / 2 - x0 * k;
  const dy = b.y + (b.h - (y1 - y0) * k) / 2 - y0 * k;
  return pts.map((p) => [p[0] * k + dx, p[1] * k + dy] as const);
}

const regular = (n: number, b: Box): Pt[] => fit(radial(n, -Math.PI / 2 + (n % 2 ? 0 : Math.PI / n)), b);

/** Outline points of a preset shape in label dots (checkbox is a rounded square, handled separately). */
function shapePoints(el: ShapeElement, b: Box): Pt[] {
  const { x, y, w, h } = b;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const slant = Math.min(w * 0.25, h * 0.5);
  switch (el.shape) {
    case 'triangle':
    case 'warning':
    case 'checkbox': return [[cx, y], [x + w, y + h], [x, y + h]];
    case 'diamond': return [[cx, y], [x + w, cy], [cx, y + h], [x, cy]];
    case 'pentagon': return regular(5, b);
    case 'hexagon': return regular(6, b);
    case 'octagon': return regular(8, b);
    case 'star': {
      const n = el.vertices ?? 5;
      return fit(radial(n, -Math.PI / 2, el.innerRadius ?? 0.5), b);
    }
    case 'chevron': {
      const d = el.headRatio !== undefined ? el.headRatio * w : Math.min(w * 0.4, h / 2);
      return [[x, y], [x + w - d, y], [x + w, cy], [x + w - d, y + h], [x, y + h], [x + d, cy]];
    }
    case 'arrow': {
      const hx = x + w - (el.headRatio ?? 0.4) * w;
      const t = ((el.shaftRatio ?? 0.45) * h) / 2;
      return [[x, cy - t], [hx, cy - t], [hx, y], [x + w, cy], [hx, y + h], [hx, cy + t], [x, cy + t]];
    }
    case 'parallelogram': return [[x + slant, y], [x + w, y], [x + w - slant, y + h], [x, y + h]];
    case 'trapezoid': return [[x + slant, y], [x + w - slant, y], [x + w, y + h], [x, y + h]];
    case 'flag': {
      const n = Math.min(w * 0.2, h * 0.5);
      return [[x, y], [x + w, y], [x + w - n, cy], [x + w, y + h], [x, y + h]];
    }
    case 'polygon':
      return el.points ? el.points.map(([px, py]) => [x + px * w, y + py * h] as const) : regular(el.vertices ?? 6, b);
  }
}

/** Twice the signed area: > 0 when the points run clockwise on screen (y down). */
const area2 = (pts: readonly Pt[]): number => pts.reduce((s, p, i) => {
  const q = pts[(i + 1) % pts.length]!;
  return s + p[0] * q[1] - q[0] * p[1];
}, 0);

/** Polygon moved inward by `o` dots (mitred), plus whether each corner is convex. */
function inset(pts: readonly Pt[], o: number): { pts: Pt[]; convex: boolean[] } {
  const n = pts.length;
  const sign = area2(pts) > 0 ? 1 : -1;
  const normal = (a: Pt, b: Pt): Pt => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(-(b[1] - a[1]) / l) * sign, ((b[0] - a[0]) / l) * sign];
  };
  const out: Pt[] = [];
  const convex: boolean[] = [];
  for (let i = 0; i < n; i++) {
    const p = pts[i]!;
    const prev = pts[(i + n - 1) % n]!;
    const next = pts[(i + 1) % n]!;
    const n1 = normal(prev, p);
    const n2 = normal(p, next);
    const k = o / Math.max(0.05, 1 + n1[0] * n2[0] + n1[1] * n2[1]);
    out.push([p[0] + (n1[0] + n2[0]) * k, p[1] + (n1[1] + n2[1]) * k]);
    convex.push(((p[0] - prev[0]) * (next[1] - p[1]) - (p[1] - prev[1]) * (next[0] - p[0])) * sign >= 0);
  }
  return { pts: out, convex };
}

/** Begin a closed polygon path with corners rounded by `r` (per corner, clamped to fit). */
function polyPath(ctx: DrawEnv['ctx'], pts: readonly Pt[], r: readonly number[]): void {
  const n = pts.length;
  const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  ctx.beginPath();
  const s = mid(pts[n - 1]!, pts[0]!);
  ctx.moveTo(s[0], s[1]);
  for (let i = 0; i < n; i++) {
    const p = pts[i]!;
    const prev = pts[(i + n - 1) % n]!;
    const next = pts[(i + 1) % n]!;
    const m = mid(p, next);
    const a = Math.hypot(prev[0] - p[0], prev[1] - p[1]);
    const c = Math.hypot(next[0] - p[0], next[1] - p[1]);
    const cos = ((prev[0] - p[0]) * (next[0] - p[0]) + (prev[1] - p[1]) * (next[1] - p[1])) / (a * c || 1);
    const tanHalf = Math.sqrt(Math.max(0, (1 - cos) / (1 + cos || 1e-9)));
    const rr = Math.min(r[i] ?? 0, (Math.min(a, c) / 2) * tanHalf);
    if (rr > 0.01) ctx.arcTo(p[0], p[1], m[0], m[1], rr);
    else ctx.lineTo(p[0], p[1]);
  }
  ctx.closePath();
}

/** Polygon outline builder for `paintClosed`: inset by the stroke offset, corners rounded by `radius`. */
const polyOutline = (ctx: DrawEnv['ctx'], pts: readonly Pt[], radius: number) => (o: number) => {
  const p = inset(pts, o);
  polyPath(ctx, p.pts, p.convex.map((cv) => (radius ? Math.max(0, cv ? radius - o : radius + o) : 0)));
};

/** Mark colour on top of a shape: paper on a black fill, ink otherwise. */
const markColor = (env: DrawEnv, fill: Fill | undefined): string => (fill === 'black' ? env.paper : env.ink);

export const paintShape: Painter = (env, laid) => {
  const el = laid.element as ShapeElement;
  const b = snapBox(laid.box);
  const { ctx } = env;
  if (el.shape === 'checkbox') {
    const side = Math.min(b.w, b.h);
    const x = b.x + Math.floor((b.w - side) / 2);
    const y = b.y + Math.floor((b.h - side) / 2);
    const r = el.radius ?? Math.round(side * 0.15);
    paintClosed(env, el, (o) => roundRectPath(ctx, x + o, y + o, side - 2 * o, side - 2 * o, Math.max(0, r - o)));
    if (!el.checked) return;
    ctx.save();
    ctx.strokeStyle = markColor(env, el.fill);
    ctx.lineWidth = Math.max(2, Math.round(side * 0.12));
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.beginPath();
    poly(ctx, [[x + side * 0.25, y + side * 0.52], [x + side * 0.43, y + side * 0.7], [x + side * 0.76, y + side * 0.31]], false);
    ctx.stroke();
    ctx.restore();
    return;
  }
  const radius = el.radius ?? (el.shape === 'warning' ? Math.round(Math.min(b.w, b.h) * 0.1) : 0);
  paintClosed(env, el, polyOutline(ctx, shapePoints(el, b), radius));
  if (el.shape !== 'warning') return;
  // The "!": a round-capped bar and a dot, in the colour opposite the fill.
  const t = Math.max(2, Math.round(Math.min(b.w, b.h) * 0.1));
  const cx = b.x + b.w / 2;
  ctx.save();
  ctx.fillStyle = ctx.strokeStyle = markColor(env, el.fill);
  ctx.lineWidth = t;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx, b.y + b.h * 0.4);
  ctx.lineTo(cx, b.y + b.h * 0.64);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, b.y + b.h * 0.79, t * 0.6, 0, 2 * Math.PI);
  ctx.fill();
  ctx.restore();
};
