/**
 * Build library/index.json from the files on disk.
 *   node library/tools/build-index.ts
 * Category names/icons/order live here; featured templates are listed in FEATURED.
 * Thumbnails point at previews/<id>.png (made by preview.ts).
 */
import { readFileSync, readdirSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseComponent, parseLayout, parseTemplate, parseLibraryIndex } from '../../app/core/src/schema/validate.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

const CATEGORIES: [id: string, name: string, icon: string][] = [
  ['basics', 'Basics', 'lucide:tag'],
  ['kitchen', 'Kitchen & pantry', 'lucide:chef-hat'],
  ['freezer', 'Freezer', 'lucide:snowflake'],
  ['storage', 'Storage & bins', 'lucide:box'],
  ['workshop', 'Workshop', 'lucide:wrench'],
  ['electrical', 'Electrical', 'lucide:zap'],
  ['plumbing', 'Plumbing', 'mdi:pipe'],
  ['garden', 'Garden', 'lucide:sprout'],
  ['office', 'Office', 'lucide:folder'],
  ['shipping', 'Shipping & moving', 'lucide:package'],
  ['assets', 'Asset tags', 'lucide:qr-code'],
  ['safety', 'Safety', 'mdi:alert'],
  ['retail', 'Retail & prices', 'lucide:receipt'],
  ['badges', 'Name badges', 'lucide:id-card'],
  ['filament', '3D printing', 'lucide:disc-3'],
  ['lab', 'Lab & samples', 'lucide:flask-conical'],
  ['electronics', 'Electronics', 'lucide:cpu'],
  ['renovation', 'Home renovation', 'lucide:paint-roller'],
];
const FEATURED = [
  'kitchen/pantry-jar', 'freezer/freezer-bag', 'storage/bin-qr', 'electrical/breaker-circuit',
  'shipping/shipping-label-tall', 'assets/asset-tag', 'safety/safety-sign-tall', 'badges/hello-name',
];

const walk = (dir: string): string[] => {
  let out: string[] = [];
  let names: string[] = [];
  try { names = readdirSync(dir); } catch { return out; }
  for (const n of names.sort()) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) out = out.concat(walk(p)); else if (n.endsWith('.json')) out.push(p);
  }
  return out;
};
const rel = (p: string) => relative(ROOT, p).split(sep).join('/');
const load = (p: string): unknown => JSON.parse(readFileSync(p, 'utf8'));

const layouts = walk(join(ROOT, 'layouts')).flatMap((f) => {
  const r = parseLayout(load(f));
  return r.ok ? [{ id: r.value.id, path: rel(f), name: r.value.name }] : [];
});
const components = walk(join(ROOT, 'components')).flatMap((f) => {
  const r = parseComponent(load(f));
  return r.ok ? [{ id: r.value.id, path: rel(f), name: r.value.name }] : [];
});
const catOrder = new Map(CATEGORIES.map(([id], i) => [id, i]));
const templates = walk(join(ROOT, 'templates')).flatMap((f) => {
  const r = parseTemplate(load(f));
  if (!r.ok) { console.warn(`skip ${rel(f)} (invalid)`); return []; }
  const t = r.value;
  const thumb = `previews/${t.id}.png`;
  const fi = FEATURED.indexOf(t.id);
  return [{
    id: t.id, path: rel(f), name: t.name, category: t.category!, media: t.media.size ?? '30x50',
    tags: t.tags ?? [], ...(fi >= 0 ? { featured: true } : {}),
    ...(existsSync(join(ROOT, thumb)) ? { thumbnail: thumb } : {}),
  }];
}).sort((a, b) => (catOrder.get(a.category)! - catOrder.get(b.category)!) || (a.media === b.media ? 0 : a.media === '30x50' ? -1 : 1) || a.id.localeCompare(b.id))
  .map((t, i, arr) => ({ ...t, order: arr.slice(0, i).filter((x) => x.category === t.category).length + 1 }));

const used = new Set(templates.map((t) => t.category));
const index = {
  $schema: '../app/core/schema/p1l-library-1.schema.json',
  schema: 'p1l-library/1',
  name: 'PrintR built-in library',
  categories: CATEGORIES.filter(([id]) => used.has(id)).map(([id, name, icon], i) => ({ id, name, icon, order: i + 1 })),
  templates, components, layouts,
  assets: [] as unknown[],
};
const check = parseLibraryIndex(index);
if (!check.ok) { console.error(check.issues); process.exit(1); }
writeFileSync(join(ROOT, 'index.json'), JSON.stringify(index, null, 2) + '\n');
console.log(`index.json: ${index.categories.length} categories, ${templates.length} templates (${templates.filter((t) => t.featured).length} featured), ${components.length} components, ${layouts.length} layouts`);
