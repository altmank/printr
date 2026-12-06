/**
 * Text: measuring (for stacks and auto-sized boxes) and painting. One layout routine serves both, so the size
 * layout reserves is the size the painter draws. 1 px = 1 dot; the print canvas is thresholded afterwards.
 *
 * Model: the text is parsed into paragraphs (explicit `\n`) of code points, each flagged bold or not (`**…**`
 * markup). A size is chosen (`fit`), paragraphs are wrapped greedily at that size, and lines are drawn piece by
 * piece (runs of one weight, spaces separately) so measurement, justification and drawing always agree.
 *
 * Fonts: each run's CSS font lists the element's font, then its fallback chain (fonts/fallback.ts), and parsing
 * replaces characters no bundled font has, so no system font is ever drawn.
 */
import { coverText, fontStack, fontsUsed } from '../fonts/fallback.ts';
import { resolveFont } from '../fonts/load.ts';
import { fontInfo } from '../fonts/registry.ts';
import { applyTransform, insets } from '../layout/layout.ts';
import { FONT_WEIGHT_NAMES } from '../schema/common.ts';
import type { TextElement } from '../schema/elements.ts';
import type { Defaults } from '../schema/template.ts';
import type { Box, LaidOutElement } from '../layout/layout.ts';
import type { DrawableImage, RenderCanvas, RenderContext2D } from './canvas.ts';
import type { DrawEnv, Painter } from './env.ts';
import { roundRectPath } from './paint.ts';

const ELLIPSIS = '…';
const SKEW = Math.tan((12 * Math.PI) / 180);
const EPS = 0.01;

/** Code points with a bold flag each. `last`: ends a paragraph (not justified). */
interface Line { ch: string[]; bold: boolean[]; last: boolean }

interface Style {
  el: TextElement;
  /** Bundled font id. */
  id: string;
  /** CSS family lists (the face, then its fallbacks): [regular, bold]. */
  families: [string, string];
  size: number;
  ls: number;
  lineHeight: number;
  cap: boolean;
}

/** Font metrics as fractions of the size. */
interface Metrics { cap: number; asc: number; desc: number }

/** One size of a style: fonts, vertical metrics and a cached advance measurer. */
interface Sized {
  size: number;
  font: [string, string];
  m: Metrics;
  ls: number;
  lineH: number;
  /** Block extent above the first baseline and below the last (cap: cap height and 0; em: ascent and descent). */
  top: number;
  bottom: number;
  run(s: string, bold: boolean): Run;
}

/** A measured run: advance (letter spacing after every code point), ink extent from its origin, ink above/below the baseline. */
interface Run { adv: number; l: number; r: number; a: number; d: number }

/**
 * `w`: ink width of each line; `off`: where that ink starts, from the line's origin. `clip`: nothing fitted, so
 * the painter clips to the box. `broken`: a word was split. `truncated`: lines were dropped or ellipsized.
 */
interface Block { z: Sized; lines: Line[]; w: number[]; off: number[]; h: number; clip: boolean; broken: boolean; truncated: boolean }

/** What the painter actually drew for one text element (see `RenderResult.text`). */
export interface TextReport {
  /** Font size used, in dots. */
  readonly size: number;
  /** Lines drawn. */
  readonly lines: number;
  /**
   * Ink bounds of what was drawn (after clipping), in label dots in the element's own unrotated frame (the same
   * frame as its layout `box`; apply the element's rotation the same way). `null` when nothing visible was drawn.
   */
  readonly ink: Box | null;
  /** The text did not fit its box: it was clipped, cut to fewer lines, or ellipsized. */
  readonly overflow: boolean;
  /** Lines were dropped (`maxLines` or box height) or ended in "…". */
  readonly truncated: boolean;
  /** A word wider than the box was split between characters. */
  readonly brokenWords: boolean;
  /** Drawing was clipped to the box (some ink may be cut). */
  readonly clipped: boolean;
}

const nativeLS = (ctx: RenderContext2D): boolean => 'letterSpacing' in ctx;

function setFont(ctx: RenderContext2D, font: string, ls: number): void {
  ctx.font = font;
  if (nativeLS(ctx)) ctx.letterSpacing = `${ls}px`;
}

/** Measured each time (cheap), so a font that finishes loading later is never shadowed by stale numbers. */
function metrics(ctx: RenderContext2D, families: string): Metrics {
  setFont(ctx, `1000px ${families}`, 0);
  const h = ctx.measureText('H');
  return { cap: h.actualBoundingBoxAscent / 1000, asc: (h.fontBoundingBoxAscent || 900) / 1000, desc: (h.fontBoundingBoxDescent || 250) / 1000 };
}

/** The bundled font and weight a text element is set in. */
function fontOf(el: TextElement, d: Defaults | undefined): { id: string; weight: number } {
  const req = el.weight ?? d?.weight ?? 400;
  return resolveFont(el.font ?? d?.font, typeof req === 'number' ? req : FONT_WEIGHT_NAMES[req]);
}

function style(family: DrawEnv['fontFamily'], el: TextElement, d: Defaults | undefined): Style {
  const f = fontOf(el, d);
  const weights = fontInfo(f.id)!.weights;
  const bold = weights.find((w) => w >= f.weight + 300) ?? Math.max(...weights);
  return {
    el, id: f.id, families: [fontStack(f.id, f.weight, family), fontStack(f.id, bold, family)], size: el.size ?? d?.size ?? 32,
    ls: el.letterSpacing ?? 0, lineHeight: el.lineHeight ?? 1.15, cap: (el.textBox ?? 'cap') === 'cap',
  };
}

function sized(ctx: RenderContext2D, st: Style, size: number): Sized {
  const m = metrics(ctx, st.families[0]);
  const font: [string, string] = [`${size}px ${st.families[0]}`, `${size}px ${st.families[1]}`];
  const cache = new Map<string, Run>();
  return {
    size, font, m, ls: st.ls, lineH: size * st.lineHeight,
    top: (st.cap ? m.cap : m.asc) * size, bottom: st.cap ? 0 : m.desc * size,
    run(s, bold) {
      const key = (bold ? '1' : '0') + s;
      let r = cache.get(key);
      if (!r) {
        const n = [...s].length;
        setFont(ctx, font[bold ? 1 : 0], 0);
        const m = ctx.measureText(s);
        let adv = m.width + st.ls * n;
        if (nativeLS(ctx) && st.ls) {
          ctx.letterSpacing = `${st.ls}px`;
          adv = ctx.measureText(s).width;
        }
        r = { adv, l: -m.actualBoundingBoxLeft, r: m.actualBoundingBoxRight + st.ls * (n - 1), a: m.actualBoundingBoxAscent, d: m.actualBoundingBoxDescent };
        // Defensive: a canvas that returns NaN for an unknown glyph must not poison layout.
        for (const k of ['adv', 'l', 'r', 'a', 'd'] as const) if (!Number.isFinite(r[k])) r[k] = 0;
        cache.set(key, r);
      }
      return r;
    },
  };
}

/** Split a line into same-weight runs, with every space its own piece (justify stretches those). */
function pieces(l: Line): { s: string; b: boolean; sp: boolean }[] {
  const out: { s: string; b: boolean; sp: boolean }[] = [];
  l.ch.forEach((c, i) => {
    const b = l.bold[i]!;
    const sp = c === ' ';
    const p = out[out.length - 1];
    if (p && !sp && !p.sp && p.b === b) p.s += c;
    else out.push({ s: c, b, sp });
  });
  return out;
}

/** Ink extent of a line: width, and its start from the line's origin. Lines align and fit by their ink. */
function inkOf(z: Sized, l: Line): { w: number; off: number } {
  let [pos, a, b] = [0, Infinity, -Infinity];
  for (const p of pieces(l)) {
    const r = z.run(p.s, p.b);
    if (!p.sp) [a, b] = [Math.min(a, pos + r.l), Math.max(b, pos + r.r)];
    pos += r.adv;
  }
  return b > a ? { w: b - a, off: a } : { w: 0, off: 0 };
}
const width = (z: Sized, l: Line): number => inkOf(z, l).w;

const slice = (l: Line, a: number, b: number, last = false): Line => ({ ch: l.ch.slice(a, b), bold: l.bold.slice(a, b), last });

/** Control characters draw as nothing or as boxes depending on the platform: tabs become spaces, the rest go. */
const CONTROL = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/g;

/** `text` with controls cleaned up and each line reduced to characters a bundled font has (`coverText`). */
const drawable = (text: string, id: string): string =>
  text.replace(/\t/g, ' ').replace(CONTROL, '').split('\n').map((line) => coverText(line, id)).join('\n');

function parse(text: string, markup: boolean | undefined, id: string): Line[] {
  const cps = [...drawable(text, id)];
  const lines: Line[] = [];
  let cur: Line = { ch: [], bold: [], last: true };
  let bold = false;
  for (let i = 0; i < cps.length; i++) {
    const c = cps[i]!;
    if (markup && c === '*' && cps[i + 1] === '*') {
      bold = !bold;
      i++;
    } else if (c === '\n') {
      lines.push(cur);
      cur = { ch: [], bold: [], last: true };
    } else {
      cur.ch.push(c);
      cur.bold.push(bold);
    }
  }
  lines.push(cur);
  return lines;
}

/**
 * Greedy wrap at spaces and after hyphens. A word wider than the line is broken between code points, and the
 * result is flagged `broken` (fitting rejects such sizes unless nothing else fits).
 */
function wrap(z: Sized, p: Line, maxW: number): { lines: Line[]; broken: boolean } {
  if (width(z, p) <= maxW + EPS) return { lines: [p], broken: false };
  let broken = false;
  const n = p.ch.length;
  const out: Line[] = [];
  let a = 0;
  while (a < n) {
    let end = -1;
    let firstEnd = n;
    for (let e = a + 1; e <= n; e++) {
      if (p.ch[e - 1] === ' ' || !(e === n || p.ch[e] === ' ' || p.ch[e - 1] === '-')) continue;
      if (firstEnd === n) firstEnd = e;
      if (width(z, slice(p, a, e)) > maxW + EPS) break;
      end = e;
    }
    if (end < 0) {
      broken = true;
      end = a + 1;
      while (end < firstEnd && width(z, slice(p, a, end + 1)) <= maxW + EPS) end++;
    }
    out.push(slice(p, a, end));
    a = end;
    while (a < n && p.ch[a] === ' ') a++;
  }
  out[out.length - 1]!.last = p.last;
  return { lines: out, broken };
}

/** Shorten a line until it fits with "…" appended. */
function ellipsize(z: Sized, l: Line, maxW: number): Line {
  const b = l.bold[l.ch.length - 1] ?? false;
  for (let k = l.ch.length; ; k--) {
    let j = k;
    while (j > 0 && l.ch[j - 1] === ' ') j--;
    const cand: Line = { ch: [...l.ch.slice(0, j), ELLIPSIS], bold: [...l.bold.slice(0, j), b], last: true };
    if (k === 0 || width(z, cand) <= maxW + EPS) return cand;
  }
}

function block(z: Sized, lines: Line[], flags: Partial<Pick<Block, 'clip' | 'broken' | 'truncated'>> = {}): Block {
  const ink = lines.map((l) => inkOf(z, l));
  return {
    z, lines, w: ink.map((i) => i.w), off: ink.map((i) => i.off), h: z.top + z.bottom + (lines.length - 1) * z.lineH,
    clip: false, broken: false, truncated: false, ...flags,
  };
}

/**
 * Choose the size and lines for an area. Wrapping (when on) takes part in fitting: the result is the largest
 * size in range at which the wrapped text fits without splitting a word; failing that, the largest at which it
 * fits with words split. If nothing fits, the smallest size is used, the text is cut to `maxLines` and to the
 * lines that fit the height (the last ending in "…" with `ellipsis`), and the painter clips it to the box.
 */
function layoutText(ctx: RenderContext2D, st: Style, paras: Line[], maxW: number, maxH: number, fit: NonNullable<TextElement['fit']>): Block {
  const el = st.el;
  const maxLines = el.maxLines ?? Infinity;
  const min = Math.min(el.minSize ?? 6, st.size);
  const max = Math.max(el.maxSize ?? 400, st.size);
  const [lo, hi] = fit === 'none' ? [st.size, st.size]
    : fit === 'shrink' ? [Math.ceil(min), Math.floor(st.size)]
      : fit === 'grow' ? [Math.ceil(st.size), Math.floor(max)]
        : [Math.ceil(min), Math.floor(max)];
  const cache = new Map<number, Block>();
  const at = (s: number): Block => {
    let k = cache.get(s);
    if (!k) {
      const z = sized(ctx, st, s);
      if (!el.wrap) k = block(z, paras);
      else {
        const ws = paras.map((p) => wrap(z, p, maxW));
        k = block(z, ws.flatMap((w) => w.lines), { broken: ws.some((w) => w.broken) });
      }
      cache.set(s, k);
    }
    return k;
  };
  const fits = (k: Block, splitOk: boolean): boolean =>
    (splitOk || !k.broken) && k.lines.length <= maxLines && k.h <= maxH + EPS && k.w.every((w) => w <= maxW + EPS);
  /** Largest size in [lo, hi] that fits (fitting is monotonic in size). */
  const largest = (splitOk: boolean): Block | undefined => {
    if (fits(at(hi), splitOk)) return at(hi);
    let found: Block | undefined;
    for (let a = lo, b = hi - 1; a <= b;) {
      const mid = (a + b) >> 1;
      const k = at(mid);
      if (fits(k, splitOk)) [found, a] = [k, mid + 1];
      else b = mid - 1;
    }
    return found;
  };
  const found = largest(false) ?? (el.wrap ? largest(true) : undefined);
  if (found) return found;

  const best = at(lo);
  const z = best.z;
  let lines = best.lines;
  // Keep only whole lines that fit the height (at least one), so no line is sliced through by the clip.
  const limit = Math.min(maxLines, Math.max(1, Math.floor((maxH - z.top - z.bottom) / z.lineH + EPS) + 1));
  let truncated = false;
  if (lines.length > limit) {
    truncated = true;
    lines = lines.slice(0, limit);
    const lastLine = lines[limit - 1]!;
    lines[limit - 1] = el.ellipsis ? ellipsize(z, lastLine, maxW) : { ...lastLine, last: true };
  }
  if (el.ellipsis) {
    lines = lines.map((l) => {
      if (width(z, l) <= maxW + EPS) return l;
      truncated = true;
      return ellipsize(z, l, maxW);
    });
  }
  return block(z, lines, { clip: true, broken: best.broken, truncated });
}

/**
 * Natural size of a text element's content (without padding: layout adds it). `maxWidth` is the box width
 * (padding included) when the text must wrap or shrink to a width. `grow`/`fill` measure at `size`.
 */
export function measureText(
  ctx: RenderContext2D, fontFamily: DrawEnv['fontFamily'], el: TextElement, text: string, defaults: Defaults | undefined, maxWidth?: number,
): { w: number; h: number } {
  const t = applyTransform(text, el.transform);
  if (!t) return { w: 0, h: 0 };
  const p = insets(el.padding);
  const maxW = maxWidth === undefined ? Infinity : Math.max(0, maxWidth - p.l - p.r);
  const st = style(fontFamily, el, defaults);
  const k = layoutText(ctx, st, parse(t, el.markup, st.id), maxW, Infinity, el.fit === 'shrink' ? 'shrink' : 'none');
  if (nativeLS(ctx)) ctx.letterSpacing = '0px';
  return { w: Math.ceil(Math.max(0, ...k.w)), h: Math.ceil(k.h) };
}

/** Ids of the bundled fonts that draw a text element's content (its font, Inter, fallback fonts). Render loads them. */
export function textFonts(el: TextElement, content: string | undefined, defaults: Defaults | undefined): Set<string> {
  const { id } = fontOf(el, defaults);
  return fontsUsed(drawable(applyTransform(content ?? el.text, el.transform), id), id);
}

/**
 * The text area, style and laid-out block of a text element, or null when its text is empty. `forceSize` sets the
 * size and turns fitting off (fit groups).
 */
function textBlock(ctx: RenderContext2D, family: DrawEnv['fontFamily'], el: LaidOutElement, forceSize?: number) {
  if (el.element.type !== 'text') return null;
  const e = el.element;
  const text = applyTransform(el.content ?? e.text, e.transform);
  if (!text) return null;
  const p = insets(e.padding);
  const box = el.box;
  const area = { x: box.x + p.l, y: box.y + p.t, w: Math.max(0, box.w - p.l - p.r), h: Math.max(0, box.h - p.t - p.b) };
  const base = style(family, e, el.defaults);
  const st = forceSize === undefined ? base : { ...base, size: forceSize };
  const k = layoutText(ctx, st, parse(text, e.markup, st.id), area.w, area.h, forceSize === undefined ? (e.fit ?? 'none') : 'none');
  return { area, st, k };
}

/**
 * Shared sizes of fit groups: for every visible, non-empty text with a `fitGroup`, the smallest size any member of
 * its group (same owner, same name) fits at. Returns element id → size.
 */
export function fitGroupSizes(ctx: RenderContext2D, family: DrawEnv['fontFamily'], els: readonly LaidOutElement[]): Map<string, number> {
  const groups = new Map<string, { ids: string[]; size: number }>();
  for (const el of els) {
    if (el.element.type !== 'text' || !el.element.fitGroup || !el.visible) continue;
    const k = textBlock(ctx, family, el)?.k;
    if (!k) continue;
    const key = JSON.stringify([el.owner ?? '', el.element.fitGroup]);
    const g = groups.get(key) ?? { ids: [], size: Infinity };
    g.ids.push(el.id);
    g.size = Math.min(g.size, k.z.size);
    groups.set(key, g);
  }
  if (nativeLS(ctx)) ctx.letterSpacing = '0px';
  return new Map([...groups.values()].flatMap((g) => g.ids.map((id) => [id, g.size] as const)));
}

export const paintText: Painter = (env, el) => {
  if (el.element.type !== 'text') return;
  // Draw first: `env.reportText?.(…, drawText())` would skip drawing when nobody collects reports (preview pass).
  const report = drawText(env, el);
  env.reportText?.(el.id, report);
};

const NOTHING: TextReport = { size: 0, lines: 0, ink: null, overflow: false, truncated: false, brokenWords: false, clipped: false };

function drawText(env: DrawEnv, el: Parameters<Painter>[1]): TextReport {
  if (el.element.type !== 'text') return NOTHING;
  const e = el.element;
  const { ctx } = env;
  const box = el.box;
  if (e.invert) {
    roundRectPath(ctx, box.x, box.y, box.w, box.h, e.radius);
    ctx.fillStyle = env.ink;
    ctx.fill();
  }
  const laid = textBlock(ctx, env.fontFamily, el, env.textSize?.(el.id));
  if (!laid) return NOTHING;
  const { area, st, k } = laid;
  const { z } = k;

  const color = e.invert || (e.color ?? el.defaults?.color) === 'white' ? env.paper : env.ink;
  // Print: draw into a layer and threshold its coverage at TEXT_INK_THRESHOLD (see there); preview draws directly.
  const layer = env.mode === 'print' ? textLayer(env) : null;
  const g = layer?.ctx ?? ctx;
  g.fillStyle = layer ? '#000' : color;
  g.textBaseline = 'alphabetic';
  g.textAlign = 'left';
  const clipRect: Box = { x: box.x, y: box.y, w: box.w, h: box.h + (st.cap ? z.m.desc * z.size : 0) };
  if (k.clip) {
    g.beginPath();
    g.rect(clipRect.x, clipRect.y, clipRect.w, clipRect.h);
    g.clip();
  }
  let ink: { l: number; t: number; r: number; b: number } | null = null;
  const addInk = (l: number, t: number, r: number, b: number) => {
    if (r <= l || b <= t) return;
    ink = ink ? { l: Math.min(ink.l, l), t: Math.min(ink.t, t), r: Math.max(ink.r, r), b: Math.max(ink.b, b) } : { l, t, r, b };
  };
  const align = e.align ?? 'left';
  const ha = align === 'center' ? 0.5 : align === 'right' ? 1 : 0;
  const va = e.valign === 'top' ? 0 : e.valign === 'bottom' ? 1 : 0.5;
  const top = area.y + (area.h - k.h) * va;
  const thick = Math.max(1, Math.round(z.size / 14));

  k.lines.forEach((l, i) => {
    const base = Math.round(top + z.top + i * z.lineH);
    const lw = k.w[i]!;
    const spaces = l.ch.filter((c) => c === ' ').length;
    const extra = align === 'justify' && !l.last && spaces && lw < area.w ? (area.w - lw) / spaces : 0;
    // A line wider than the area starts at its left edge (as CSS does), so the start of the text stays visible.
    const x0 = Math.round(area.x + (lw > area.w + EPS ? 0 : (area.w - lw) * ha));
    g.save();
    if (e.italic) {
      g.translate(0, base);
      g.transform(1, 0, -SKEW, 1, 0, 0);
      g.translate(0, -base);
    }
    let x = x0 - k.off[i]!;
    let [up, down] = [0, 0];
    for (const pc of pieces(l)) {
      const r = z.run(pc.s, pc.b);
      if (!pc.sp) {
        drawRun(g, z, pc.s, pc.b, x, base);
        [up, down] = [Math.max(up, r.a), Math.max(down, r.d)];
      }
      x += r.adv + (pc.sp ? extra : 0);
    }
    g.restore();
    const span = Math.round(extra ? area.w : lw);
    // Italic shears about the baseline: ink above it leans right, ink below leans left.
    const lean = e.italic ? [SKEW * down, SKEW * up] : [0, 0];
    if (lw > 0) addInk(x0 - lean[0]!, base - up, x0 + span + lean[1]!, base + down);
    const underY = base + Math.max(1, Math.round(z.size * 0.08));
    if (e.underline) {
      g.fillRect(x0, underY, span, thick);
      addInk(x0, underY, x0 + span, underY + thick);
    }
    if (e.strike) g.fillRect(x0, Math.round(base - z.m.cap * z.size * 0.42 - thick / 2), span, thick);
  });

  if (layer) stampLayer(env, layer, color === env.paper);
  const overflowed = k.clip || k.h > area.h + EPS || k.w.some((w) => w > area.w + EPS);
  return {
    size: z.size, lines: k.lines.length, ink: inkBox(ink, k.clip ? clipRect : null), overflow: overflowed || k.truncated,
    truncated: k.truncated, brokenWords: k.broken, clipped: k.clip,
  };
}

/**
 * Coverage (alpha 0–255) from which a text pixel prints black. The canvas-wide threshold is 128 (half covered),
 * which drops the hairlines of small regular-weight text (10-dot Inter "u" loses its stems). Text alone uses a
 * lower cut; at large sizes it widens edges by well under half a dot.
 */
export const TEXT_INK_THRESHOLD = 80;

interface Layer { canvas: RenderCanvas; ctx: RenderContext2D }

function textLayer(env: DrawEnv): Layer {
  const canvas = env.factory.create(env.media.width, env.media.height);
  const g = canvas.getContext('2d');
  if (!g) throw new Error('canvas has no 2D context');
  g.setTransform(env.ctx.getTransform());
  return { canvas, ctx: g };
}

/** Threshold the layer's coverage and draw it onto the label as solid ink (or paper, for white text). */
function stampLayer(env: DrawEnv, layer: Layer, white: boolean): void {
  const { width, height } = env.media;
  if (!width || !height) return;
  const img = layer.ctx.getImageData(0, 0, width, height);
  const d = img.data;
  const v = white ? 255 : 0;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = d[i + 1] = d[i + 2] = v;
    d[i + 3] = d[i + 3]! >= TEXT_INK_THRESHOLD ? 255 : 0;
  }
  layer.ctx.putImageData(img, 0, 0);
  env.ctx.save();
  env.ctx.setTransform(1, 0, 0, 1, 0, 0);
  env.ctx.drawImage(layer.canvas as unknown as DrawableImage, 0, 0);
  env.ctx.restore();
}

/** Ink bounds as a box, cut to the clip rectangle when there is one. */
function inkBox(i: { l: number; t: number; r: number; b: number } | null, clip: Box | null): Box | null {
  if (!i) return null;
  let { l, t, r, b } = i;
  if (clip) [l, t, r, b] = [Math.max(l, clip.x), Math.max(t, clip.y), Math.min(r, clip.x + clip.w), Math.min(b, clip.y + clip.h)];
  return r > l && b > t ? { x: l, y: t, w: r - l, h: b - t } : null;
}

function drawRun(ctx: RenderContext2D, z: Sized, s: string, bold: boolean, x: number, y: number): void {
  setFont(ctx, z.font[bold ? 1 : 0], z.ls);
  if (nativeLS(ctx) || !z.ls) {
    ctx.fillText(s, x, y);
    return;
  }
  const cps = [...s];
  cps.forEach((c, i) => ctx.fillText(c, x + ctx.measureText(cps.slice(0, i).join('')).width + z.ls * i, y));
}
