/**
 * Validate the whole library: schema (via @p1l/core's parsers) plus house-style lint from STYLE.md.
 * Usage: node library/tools/validate.ts [path-filter]
 * Exit code 1 on any error. Warnings are printed but don't fail.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  parseComponent, parseLayout, parseTemplate, effectiveZones, type Issue,
} from '../../app/core/src/schema/validate.ts';
import type { Component, Layout, Template } from '../../app/core/src/schema/template.ts';
import type { Element } from '../../app/core/src/schema/elements.ts';
import { MEDIA_SIZES, resolveMedia, orientFor } from '../../app/core/src/schema/media.ts';
import { resolveZoneBox } from '../../app/core/src/layout/layout.ts';
import { render } from '../../app/core/src/render/render.ts';
import { nodeCanvasFactory, nodeFontResolver, fileAssetResolver } from '../../app/core/src/node/index.ts';
import { withoutText, componentWithoutText, wideRows } from './ink-rule.ts';

type AnyZone = { id: string; x?: number | string; y?: number | string; w?: number | string; h?: number | string; right?: number | string; bottom?: number | string };
/** Sizes a doc claims: native + media.supports ('any' = every built-in). */
function claimedSizes(media: { size?: string; supports?: unknown }): string[] {
  const native = media.size ?? '30x50';
  const sup = media.supports === 'any' ? Object.keys(MEDIA_SIZES) : Array.isArray(media.supports) ? media.supports.filter((x): x is string => typeof x === 'string') : [];
  return [native, ...sup.filter((k) => k !== native)];
}
/** Canvas for a claimed size, turned to its natural orientation for the native size (as layout() does). */
const canvasOf = (key: string, native = key) => { const m = resolveMedia(orientFor(native, key)); return m ? { w: m.width, h: m.height } : null; };

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const filter = process.argv[2] ?? '';

const CATEGORIES = new Set([
  'basics', 'workshop', 'storage', 'electrical', 'plumbing', 'kitchen', 'freezer', 'garden', 'office', 'shipping',
  'assets', 'safety', 'retail', 'badges', 'filament', 'lab', 'electronics', 'renovation',
]);
const FONTS = ['inter', 'barlow-condensed', 'oswald', 'archivo-black', 'jetbrains-mono', 'roboto-slab', 'nunito'];
const SAFE = 12;
const MIN_TEXT = 15;

function walk(dir: string): string[] {
  let out: string[] = [];
  let names: string[];
  try { names = readdirSync(dir); } catch { return out; }
  for (const n of names) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) out = out.concat(walk(p));
    else if (n.endsWith('.json')) out.push(p);
  }
  return out;
}

const rel = (p: string) => relative(ROOT, p).split(sep).join('/');
const load = (p: string): unknown => JSON.parse(readFileSync(p, 'utf8'));

const layouts = new Map<string, Layout>();
const components = new Map<string, Component>();
const report = new Map<string, Issue[]>();
const add = (file: string, issues: readonly Issue[]) => {
  if (issues.length) report.set(file, [...(report.get(file) ?? []), ...issues]);
};
const err = (path: string, message: string): Issue => ({ path, message, severity: 'error' });
const warn = (path: string, message: string): Issue => ({ path, message, severity: 'warning' });

function idMatchesPath(id: string, file: string, dir: string): Issue[] {
  const expected = file.replace(/^.*?\//, '').replace(/\.json$/, ''); // strip "<dir>/"
  const want = dir === 'layouts' ? `layouts/${expected}` : expected;
  return id === want ? [] : [err('id', `id "${id}" should be "${want}" (matches the file path)`)];
}

// ---- house-style lint over elements ----
function lintElements(els: readonly Element[], path: string, canvas: { w: number; h: number } | null, out: Issue[]) {
  els.forEach((el, i) => {
    const p = `${path}[${i}]`;
    const e = el as Record<string, unknown>;
    for (const k of ['x', 'y', 'w', 'h', 'x1', 'y1', 'x2', 'y2']) {
      const v = e[k];
      if (typeof v === 'number' && v % 2 !== 0 && !(el.type === 'rect' && (k === 'w' || k === 'h') && v <= 8)) out.push(warn(`${p}.${k}`, `${k}=${v} is off the 2-dot grid (STYLE §2: multiples of 4)`));
    }
    const stroke = e.stroke;
    if (typeof stroke === 'number' && stroke > 0 && stroke < 2) out.push(err(`${p}.stroke`, 'strokes are ≥ 2 dots (STYLE §4)'));
    if (el.type === 'text') {
      const size = el.size ?? 32;
      const floor = el.fit && el.fit !== 'none' ? (el.minSize ?? size) : size;
      if (floor < MIN_TEXT) out.push(err(`${p}`, `text can reach ${floor} dots; the floor is ${MIN_TEXT} (STYLE §3)`));
      if (el.font && !FONTS.includes(el.font)) out.push(err(`${p}.font`, `font "${el.font}" is not bundled`));
      if (el.italic && size < 32) out.push(warn(`${p}.italic`, 'no italic below 32 px (STYLE §3)'));
      const w = typeof el.weight === 'number' ? el.weight : undefined;
      if (w !== undefined && w < 600 && floor < 32) out.push(warn(`${p}.weight`, `weight ${w} below 32 px; use ≥ 600 (STYLE §3)`));
      if ((el.fit === undefined || el.fit === 'none') && /\{[a-z]/.test(el.text) && !el.text.includes('|date') && !el.text.includes('{today')) {
        out.push(warn(`${p}.fit`, 'text with a field placeholder should have fit (STYLE §3)'));
      }
    }
    if (el.type === 'qr' && el.module !== undefined && el.module < 3) out.push(err(`${p}.module`, 'QR module ≥ 3 dots (STYLE §7)'));
    if (el.type === 'barcode' && el.module !== undefined && el.module < 2) out.push(err(`${p}.module`, 'barcode bar ≥ 2 dots (STYLE §7)'));
    if (canvas && el.type !== 'line' && el.type !== 'group' && !el.zone && typeof e.x === 'number' && typeof e.y === 'number'
      && typeof e.w === 'number' && typeof e.h === 'number') {
      const x = e.x as number, y = e.y as number, w = e.w as number, h = e.h as number;
      const ink = el.type === 'text' || el.type === 'icon' || el.type === 'qr' || el.type === 'barcode';
      const m = ink ? SAFE : 8;
      if (!ink && x <= 0 && x + w >= canvas.w) out.push(err(p, `box spans the full width: no edge-to-edge black (STYLE §2)`));
      else if ((x < m || x + w > canvas.w - m)) out.push(warn(p, `box x ${x}..${x + w} is outside the ${m}-dot inset (STYLE §2)`));
      if (y < m || y + h > canvas.h - m) out.push(warn(p, `box y ${y}..${y + h} is outside the ${m}-dot inset (STYLE §2)`));
    }
    if (el.type === 'group') lintElements(el.children, `${p}.children`, null, out);
  });
}

function lintZones(zones: readonly AnyZone[], canvas: { w: number; h: number }, size: string, out: Issue[]) {
  const tag = size ? ` on ${size}` : '';
  for (const z of zones) {
    for (const k of ['x', 'y', 'w', 'h', 'right', 'bottom'] as const) {
      const v = z[k];
      if (typeof v === 'number' && v % 4 !== 0 && !size) out.push(warn(`zones.${z.id}.${k}`, `${k}=${v} not a multiple of 4`));
    }
    const b = resolveZoneBox(z as never, { x: 0, y: 0, w: canvas.w, h: canvas.h });
    if (!b) { out.push(err(`zones.${z.id}`, `zone does not resolve${tag}`)); continue; }
    if (b.w < 2 || b.h < 2) { out.push(err(`zones.${z.id}`, `zone is ${Math.round(b.w)}x${Math.round(b.h)}${tag}: too small`)); continue; }
    if (b.x <= 0 && b.x + b.w >= canvas.w) out.push(err(`zones.${z.id}`, `zone spans the full width: no edge-to-edge black (STYLE §2)${tag}`));
    else if (!(z.id === 'frame' && b.x >= 8) && (b.x < SAFE - 1 || b.x + b.w > canvas.w - SAFE + 1)) out.push(warn(`zones.${z.id}`, `zone x ${Math.round(b.x)}..${Math.round(b.x + b.w)} outside the safe area${tag}`));
    if (b.y < 8 || b.y + b.h > canvas.h - 8) out.push(warn(`zones.${z.id}`, `zone y ${Math.round(b.y)}..${Math.round(b.y + b.h)} within 8 of the top/bottom edge${tag}`));
  }
}

// ---- layouts ----
for (const f of walk(join(ROOT, 'layouts'))) {
  const file = rel(f);
  const r = parseLayout(load(f));
  add(file, r.issues);
  if (r.ok) {
    layouts.set(r.value.id, r.value);
    add(file, idMatchesPath(r.value.id, file, 'layouts'));
    const out: Issue[] = [];
    claimedSizes(r.value.media).forEach((k, i, a) => { const c = canvasOf(k, a[0]); if (c) lintZones(r.value.zones, c, i ? k : '', out); });
    add(file, out);
  }
}

// ---- components ----
const compFiles = walk(join(ROOT, 'components'));
for (const f of compFiles) {
  const r = parseComponent(load(f), { fonts: FONTS });
  if (r.ok) components.set(r.value.id, r.value);
}
for (const f of compFiles) {
  const file = rel(f);
  const r = parseComponent(load(f), { fonts: FONTS, getComponent: (id) => components.get(id) });
  add(file, r.issues);
  if (r.ok) {
    add(file, idMatchesPath(r.value.id, file, 'components'));
    const out: Issue[] = [];
    lintElements(r.value.elements, 'elements', null, out);
    if (!r.value.description) out.push(warn('description', 'add a one-line description'));
    add(file, out);
  }
}

// ---- templates ----
const ropts = {
  canvasFactory: nodeCanvasFactory(), fonts: nodeFontResolver, assets: fileAssetResolver(ROOT),
  getLayout: (id: string) => layouts.get(id),
  getComponent: (id: string) => { const c = components.get(id); return c && componentWithoutText(c); },
  resolve: { now: new Date(2026, 11, 5, 10, 30) },
};
let templateCount = 0;
const ids = new Set<string>();
for (const f of walk(join(ROOT, 'templates'))) {
  const file = rel(f);
  templateCount++;
  const r = parseTemplate(load(f), { fonts: FONTS, getLayout: (id) => layouts.get(id), getComponent: (id) => components.get(id) });
  add(file, r.issues);
  if (!r.ok) continue;
  const t: Template = r.value;
  const out: Issue[] = [];
  out.push(...idMatchesPath(t.id, file, 'templates'));
  if (ids.has(t.id)) out.push(err('id', 'duplicate template id'));
  ids.add(t.id);
  if (!t.category || !CATEGORIES.has(t.category)) out.push(err('category', `category "${t.category}" is not in CATALOGUE.md`));
  else if (!t.id.startsWith(`${t.category}/`)) out.push(err('id', `id should start with "${t.category}/"`));
  if (!t.description) out.push(err('description', 'every template has a description (STYLE §9)'));
  const nt = t.tags?.length ?? 0;
  if (nt < 3 || nt > 10) out.push(warn('tags', `${nt} tags; use 3–10, synonyms welcome (STYLE §9)`));
  for (const [i, fl] of (t.fields ?? []).entries()) {
    if (!/^[a-z][a-z0-9_]*$/.test(fl.id)) out.push(err(`fields[${i}].id`, 'field ids are snake_case (STYLE §8)'));
    if (fl.label.length > 20) out.push(warn(`fields[${i}].label`, 'labels ≤ 20 chars (STYLE §8)'));
    if (/:\s*$/.test(fl.label)) out.push(warn(`fields[${i}].label`, 'no colon in labels'));
    if (fl.placeholder && /^(enter|type|your)\b/i.test(fl.placeholder)) out.push(warn(`fields[${i}].placeholder`, 'placeholder is an example value, not an instruction'));
  }
  const samples = t.samples ?? [];
  if (!samples.some((s) => /long/i.test(s.name))) out.push(err('samples', 'needs a "Long values" sample (STYLE §8)'));
  if ((t.fields ?? []).some((fl) => !fl.required) && !samples.some((s) => /minimal|empty|short/i.test(s.name))) {
    out.push(warn('samples', 'has optional fields but no "Minimal" sample'));
  }
  const sizes = claimedSizes(t.media);
  const canvas = canvasOf(sizes[0]!) ?? { w: 384, h: 240 };
  if (t.media.size === '50x80' && !t.id.endsWith('-tall')) out.push(warn('id', '50x80 templates end in -tall'));
  const { zones } = effectiveZones(t, (id) => layouts.get(id));
  sizes.forEach((k, i) => { const c = canvasOf(k, sizes[0]); if (c) lintZones(zones as AnyZone[], c, i ? k : '', out); });
  if (sizes.length > 1) {
    const abs = (els: readonly Element[]): number => els.reduce((n, el) => n + (el.type === 'group' && !el.zone ? abs(el.children) : (!el.zone && el.type !== 'component' ? 1 : 0)), 0);
    const n = abs(t.elements);
    if (n) out.push(err('elements', `${n} element(s) use absolute coordinates but media.supports claims other sizes; place them by zone (absolute never moves)`));
  }
  lintElements(t.elements, 'elements', canvas, out);
  // STYLE §2 ink rule on the rendered bitmap: no row more than half black (plain text excluded for now).
  const plain = withoutText(t);
  for (const [i, k] of sizes.entries()) {
    for (const s of samples.length ? samples : [{ name: 'Default', values: {} }]) {
      const res = await render(plain, s.values ?? {}, { ...ropts, ...(i ? { media: k } : {}) });
      for (const [y0, y1, n] of wideRows(res.bitmap as never)) {
        out.push(err('ink', `${k} "${s.name}": rows ${y0}–${y1 - 1} have up to ${n} black dots of ${res.bitmap.width}; max is half (STYLE §2)`));
      }
    }
  }
  if (/lorem|ipsum|text here/i.test(JSON.stringify(t))) out.push(err('', 'placeholder copy (lorem / "text here")'));
  add(file, out);
}

// ---- print ----
let errors = 0, warnings = 0;
for (const [file, issues] of [...report.entries()].sort()) {
  if (filter && !file.includes(filter)) continue;
  console.log(`\n${file}`);
  for (const i of issues) {
    if (i.severity === 'error') errors++; else warnings++;
    console.log(`  ${i.severity === 'error' ? 'ERROR' : 'warn '} ${i.path || '(doc)'}: ${i.message}`);
  }
}
console.log(`\n${layouts.size} layouts, ${components.size} components, ${templateCount} templates · ${errors} errors, ${warnings} warnings`);
process.exit(errors ? 1 : 0);
