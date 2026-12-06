/**
 * Render library previews with @p1l/core's renderer.
 *   node library/tools/preview.ts [filter] [--media 40x60 | 40x60-landscape]
 *   With --media: renders every template at that size; writes _sheet-<media>.png (first samples) on unfiltered runs.
 * Writes:
 *   library/previews/<template-id>.png            first sample, preview scale 2
 *   library/previews/_samples/<id>--<sample>.png  every sample (and --media variants)
 *   library/previews/_components/<id>.png, _layouts/<id>.png
 *   library/previews/_sheet*.png                  contact sheets (templates, tall, components, layouts)
 * Prints per-render issues and black coverage (STYLE: ≤ 35 %).
 */
import { readFileSync, readdirSync, statSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname, relative, sep } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { parseComponent, parseLayout, parseTemplate } from '../../app/core/src/schema/validate.ts';
import type { Component, Layout, Template } from '../../app/core/src/schema/template.ts';
import { render } from '../../app/core/src/render/render.ts';
import { stickRisk } from '../../app/core/src/render/ink.ts';
import { nodeCanvasFactory, nodeFontResolver, fileAssetResolver } from '../../app/core/src/node/index.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = join(ROOT, 'previews');
const req = createRequire(join(ROOT, '../app/core/package.json'));
const { createCanvas, loadImage } = req('@napi-rs/canvas') as typeof import('@napi-rs/canvas');

const args = process.argv.slice(2);
const mi = args.indexOf('--media');
const altMedia = mi >= 0 ? args.splice(mi, 2)[1] : undefined;
/** `40x60-landscape` → { size: '40x60', orientation: 'landscape' }. */
const altSpec = altMedia?.endsWith('-landscape') ? { size: altMedia.replace(/-landscape$/, ''), orientation: 'landscape' as const } : altMedia;
const filter = args[0] ?? '';
/** A bare category name matches that category only; anything else is a substring of the id. */
const match = (id: string) => !filter || (/^[a-z]+$/.test(filter) ? id.split('/')[0] === filter || id === filter : id.includes(filter));

const walk = (dir: string): string[] => {
  let out: string[] = [];
  let names: string[] = [];
  try { names = readdirSync(dir); } catch { return out; }
  for (const n of names) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) out = out.concat(walk(p)); else if (n.endsWith('.json')) out.push(p);
  }
  return out;
};
const load = (p: string): unknown => JSON.parse(readFileSync(p, 'utf8'));
const rel = (p: string) => relative(ROOT, p).split(sep).join('/');
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const layouts = new Map<string, Layout>();
const components = new Map<string, Component>();
for (const f of walk(join(ROOT, 'layouts'))) { const r = parseLayout(load(f)); if (r.ok) layouts.set(r.value.id, r.value); }
for (const f of walk(join(ROOT, 'components'))) { const r = parseComponent(load(f)); if (r.ok) components.set(r.value.id, r.value); }

const opts = {
  canvasFactory: nodeCanvasFactory(), fonts: nodeFontResolver, assets: fileAssetResolver(ROOT),
  getLayout: (id: string) => layouts.get(id), getComponent: (id: string) => components.get(id),
  mode: 'preview' as const, scale: 2,
  resolve: { now: new Date(2026, 11, 5, 10, 30) },
};

const popts = { getLayout: opts.getLayout, getComponent: opts.getComponent };


/** STYLE §2: rows that hold a ≥80 %-black span wider than half the label (house rule; core's stickRisk uses 55 %). */
function halfBands(b: { width: number; height: number; stride: number; data: Uint8Array }): Array<[number, number]> {
  const span = Math.floor(b.width / 2) + 1, out: Array<[number, number]> = [];
  const bit = (y: number, x: number) => (b.data[y * b.stride + (x >> 3)] >> (7 - (x & 7))) & 1;
  let start = -1;
  for (let y = 0; y <= b.height; y++) {
    let hit = false;
    if (y < b.height) {
      const P = new Int32Array(b.width + 1);
      for (let x = 0; x < b.width; x++) P[x + 1] = P[x] + bit(y, x);
      let minq = Infinity;
      for (let e = span; e <= b.width && !hit; e++) {
        const a = e - span;
        if (bit(y, a)) minq = Math.min(minq, 5 * P[a] - 4 * a);
        if (bit(y, e - 1) && 5 * P[e] - 4 * e >= minq) hit = true;
      }
    }
    if (hit && start < 0) start = y;
    if (!hit && start >= 0) { if (y - start >= 8) out.push([start, y]); start = -1; }
  }
  return out;
}

function coverage(b: { width: number; height: number; stride: number; data: Uint8Array }): number {
  let n = 0;
  for (let y = 0; y < b.height; y++) for (let x = 0; x < b.width; x++) if (b.data[y * b.stride + (x >> 3)]! & (0x80 >> (x & 7))) n++;
  return n / (b.width * b.height);
}
function save(path: string, canvas: unknown) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, (canvas as { toBuffer(m: string): Buffer }).toBuffer('image/png'));
}

type Tile = { file: string; caption: string };
async function sheet(tiles: Tile[], out: string, cols: number, title: string) {
  if (!tiles.length) return;
  const imgs = await Promise.all(tiles.map((t) => loadImage(readFileSync(t.file))));
  const cw = Math.max(...imgs.map((i) => i.width)), ch = Math.max(...imgs.map((i) => i.height));
  const pad = 16, cap = 28, head = 48;
  const rows = Math.ceil(tiles.length / cols);
  const c = createCanvas(cols * (cw + pad) + pad, head + rows * (ch + cap + pad) + pad);
  const g = c.getContext('2d');
  g.fillStyle = '#e8e6e1'; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#111'; g.font = 'bold 24px sans-serif'; g.fillText(title, pad, 32);
  imgs.forEach((img, i) => {
    const x = pad + (i % cols) * (cw + pad), y = head + Math.floor(i / cols) * (ch + cap + pad);
    g.fillStyle = '#bbb'; g.fillRect(x - 1, y - 1, img.width + 2, img.height + 2);
    g.drawImage(img, x, y);
    g.fillStyle = '#222'; g.font = '16px sans-serif'; g.fillText(tiles[i]!.caption, x, y + img.height + 20);
  });
  save(out, c);
}

const problems: string[] = [];
const note = (who: string, msg: string) => { problems.push(`${who}: ${msg}`); };

// ---- templates ----
const main: Tile[] = [], tall: Tile[] = [], all: Tile[] = [], alt: Tile[] = [];
for (const f of walk(join(ROOT, 'templates')).sort()) {
  const r = parseTemplate(load(f), popts);
  if (!r.ok) { note(rel(f), 'does not parse (run validate.ts)'); continue; }
  const t: Template = r.value;
  if (!match(t.id)) continue;
  const samples = t.samples?.length ? t.samples : [{ name: 'Default', values: {} }];
  for (const [i, s] of samples.entries()) {
    const res = await render(t, s.values ?? {}, { ...opts, ...(altSpec ? { media: altSpec } : {}) });
    const cov = coverage(res.bitmap);
    const tag = `${t.id} [${s.name}${altMedia ? ` @${altMedia}` : ''}]`;
    for (const is of res.layout.issues) note(tag, `${is.severity} ${is.path}: ${is.message}`);
    if (cov > 0.35) note(tag, `black coverage ${(cov * 100).toFixed(0)} % > 35 %`);
    for (const band of stickRisk(res.bitmap as never).bands) note(tag, `STICK (core 55 %) rows ${band.y0}..${band.y1}`);
    for (const [y0, y1] of halfBands(res.bitmap as never)) note(tag, `WIDE BLACK (> 50 %) rows ${y0}..${y1} (STYLE §2)`);
    const file = join(OUT, '_samples', `${t.id.replace('/', '--')}--${slug(s.name)}${altMedia ? `@${altMedia}` : ''}.png`);
    save(file, res.canvas);
    all.push({ file, caption: `${t.id} · ${s.name}` });
    if (i === 0 && altMedia) alt.push({ file, caption: t.id });
    if (i === 0 && !altMedia) {
      const p = join(OUT, `${t.id}.png`);
      save(p, res.canvas);
      (t.media.size === '50x80' ? tall : main).push({ file: p, caption: t.id });
    }
  }
}

// ---- components: each on a blank 30x50 label at its default size ----
const compTiles: Tile[] = [];
for (const c of [...components.values()].sort((a, b) => a.id.localeCompare(b.id))) {
  if (!match(c.id) || altMedia) continue;
  const w = Math.min(c.size.w, 360), h = Math.min(c.size.h, 216);
  const sample = c.samples?.[0]?.values ?? {};
  const t = parseTemplate({
    schema: 'p1l-template/1', id: `preview/${c.id.replace('/', '-')}`, name: c.name, media: { size: '30x50' },
    elements: [{ id: 'c', type: 'component', ref: c.id, x: 12, y: 12, w, h, ...(Object.keys(sample).length ? { params: sample } : {}) }],
  }, popts);
  if (!t.ok) { note(c.id, `wrapper failed: ${t.issues.map((i) => i.message).join('; ')}`); continue; }
  const res = await render(t.value, {}, opts);
  for (const is of res.layout.issues) note(c.id, `${is.severity} ${is.path}: ${is.message}`);
  const file = join(OUT, '_components', `${c.id.replace('/', '--')}.png`);
  save(file, res.canvas);
  compTiles.push({ file, caption: `${c.id} ${c.size.w}×${c.size.h}` });
}

// ---- layouts: zones as dashed boxes with their ids ----
const layTiles: Tile[] = [];
for (const l of [...layouts.values()].sort((a, b) => a.id.localeCompare(b.id))) {
  if (!match(l.id) || altMedia) continue;
  const t = parseTemplate({
    schema: 'p1l-template/1', id: `preview/${l.id.replace('/', '-')}`, name: l.name, media: { size: l.media.size }, layout: l.id,
    elements: l.zones.flatMap((z) => [
      { id: `${z.id}-box`, type: 'rect', zone: z.id, stroke: 2, strokeStyle: 'dashed' },
      { id: `${z.id}-id`, type: 'text', zone: z.id, text: z.id.toUpperCase(), size: 24, weight: 700, fit: 'shrink', minSize: 15, align: 'center', valign: 'middle' },
    ]),
  }, popts);
  if (!t.ok) { note(l.id, `wrapper failed: ${t.issues.map((i) => i.message).join('; ')}`); continue; }
  for (const m of [undefined, l.media.size === '50x80' ? undefined : '40x60']) {
    if (m === undefined && layTiles.some((x) => x.caption === l.id)) continue;
    const res = await render(t.value, {}, { ...opts, ...(m ? { media: m } : {}) });
    const file = join(OUT, '_layouts', `${l.id.replace('layouts/', '')}${m ? `@${m}` : ''}.png`);
    save(file, res.canvas);
    layTiles.push({ file, caption: m ? `${l.id} @${m}` : l.id });
  }
}

if (!filter && altMedia) await sheet(alt, join(OUT, `_sheet-${altMedia}.png`), altSpec && typeof altSpec === 'object' ? 4 : 6, `PrintR library @ ${altMedia}: ${alt.length} templates (first sample)`);
if (!filter && !altMedia) {
  await sheet(main, join(OUT, '_sheet.png'), 5, `PrintR library: ${main.length} templates (30×50), previews at 2×`);
  await sheet(tall, join(OUT, '_sheet-tall.png'), 4, `PrintR library: ${tall.length} tall templates (50×80)`);
  await sheet(compTiles, join(OUT, '_sheet-components.png'), 5, `PrintR components: ${compTiles.length}`);
  await sheet(layTiles, join(OUT, '_sheet-layouts.png'), 6, `PrintR layouts: ${layouts.size} (+ 40×60 adaptations)`);
}
await sheet(all, join(OUT, `_sheet-samples${filter ? `-${slug(filter)}` : ''}${altMedia ? `@${altMedia}` : ''}.png`), 4, `All samples${filter ? ` (${filter})` : ''}${altMedia ? ` @${altMedia}` : ''}`);

console.log(problems.length ? problems.join('\n') : 'no render issues');
console.log(`\nrendered ${all.length} samples, ${compTiles.length} components, ${layTiles.length} layout views → ${rel(OUT)}/`);
