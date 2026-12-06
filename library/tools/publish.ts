/**
 * Export library/ to a p1l-registry/1 folder (docs/registry.md), e.g. a clone of altmank/printr-templates.
 *
 *   node library/tools/publish.ts <registry-dir> [--author altmank] [--version 1]
 *   pnpm --dir app/core registry build <registry-dir>      # validates, renders previews, writes index.json
 *
 * Templates go through Core's publishing rules (preparePublish): samples and filled-in defaults are stripped,
 * meta.author/license/version are set. Templates that ask for personal data (address, phone, email…) are refused
 * by those rules; they are skipped here and listed. Components get the same meta; layouts are copied as is.
 * templates/, components/ and layouts/ in the target are replaced; registry.json is rewritten from
 * library/index.json's categories. Nothing else in the target is touched.
 */
import { readFileSync, readdirSync, statSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { join, relative, sep, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { preparePublish, publishIssues } from '../../app/core/src/registry/publish.ts';
import { parseComponent, parseLayout } from '../../app/core/src/schema/validate.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const opt = (name: string, dflt: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args.splice(i, 2)[1] : dflt;
};
const author = opt('--author', 'altmank');
const version = opt('--version', '1');
const dest = args[0];
if (!dest) {
  process.stderr.write('usage: node library/tools/publish.ts <registry-dir> [--author login] [--version N]\n');
  process.exit(2);
}
if (!existsSync(join(dest, '.git')) && !existsSync(join(dest, 'registry.json'))) {
  process.stderr.write(`${dest} is neither a git clone nor a registry folder; refusing to write there\n`);
  process.exit(2);
}

const walk = (dir: string): string[] =>
  existsSync(dir)
    ? readdirSync(dir).flatMap((n) => {
        const p = join(dir, n);
        return statSync(p).isDirectory() ? walk(p) : n.endsWith('.json') ? [p] : [];
      })
    : [];
const rel = (p: string) => relative(ROOT, p).split(sep).join('/');
const readJson = (p: string) => JSON.parse(readFileSync(p, 'utf8'));
const write = (path: string, doc: unknown) => {
  const out = join(dest, path);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(doc, null, 2) + '\n');
};

for (const d of ['templates', 'components', 'layouts']) rmSync(join(dest, d), { recursive: true, force: true });

const meta = { author, license: 'CC0-1.0', version };
const layouts = new Map<string, unknown>();
const components = new Map<string, unknown>();
let problems = 0;

for (const p of walk(join(ROOT, 'layouts'))) {
  const r = parseLayout(readJson(p));
  if (!r.ok) { problems++; console.log(`✗ ${rel(p)}`, r.issues); continue; }
  layouts.set(r.value.id, r.value);
  write(rel(p), readJson(p));
}

for (const p of walk(join(ROOT, 'components'))) {
  const doc = { ...readJson(p) };
  doc.meta = { ...doc.meta, ...meta };
  const r = parseComponent(doc);
  const issues = [...(r.ok ? publishIssues(r.value) : []), ...r.issues];
  if (!r.ok || issues.some((i) => i.severity === 'error')) { problems++; console.log(`✗ ${rel(p)}`, issues); continue; }
  components.set(r.value.id, r.value);
  write(rel(p), doc);
}

const published: string[] = [];
const skipped: [string, string][] = [];
const warnings: [string, string][] = [];
for (const p of walk(join(ROOT, 'templates')).sort()) {
  const src = readJson(p);
  const r = preparePublish(src, {
    meta,
    getLayout: (id: string) => layouts.get(id) as never,
    getComponent: (id: string) => components.get(id) as never,
  });
  const id = src.id as string;
  if (!r.ok) {
    skipped.push([id, r.issues.filter((i) => i.severity === 'error').map((i) => `${i.path}: ${i.message}`).join('; ')]);
    continue;
  }
  for (const i of r.issues) warnings.push([id, `${i.path}: ${i.message}`]);
  // Key order: keep the source's order, with meta replaced in place.
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(src)) if (k !== 'samples') out[k] = k === 'meta' ? r.value.meta : (r.value as Record<string, unknown>)[k];
  if (!('meta' in out)) {
    const ordered: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(out)) { ordered[k] = v; if (k === 'description') ordered.meta = r.value.meta; }
    if (!('meta' in ordered)) ordered.meta = r.value.meta;
    write(rel(p), ordered);
  } else write(rel(p), out);
  published.push(id);
}

const index = readJson(join(ROOT, 'index.json'));
const config = {
  name: 'PrintR community templates',
  categories: index.categories,
};
writeFileSync(join(dest, 'registry.json'), JSON.stringify(config, null, 2) + '\n');

console.log(`\n${published.length} templates, ${components.size} components, ${layouts.size} layouts → ${dest}`);
if (skipped.length) {
  console.log(`\nskipped ${skipped.length} (publishing rules):`);
  for (const [id, why] of skipped) console.log(`  ${id}: ${why}`);
}
if (warnings.length) {
  console.log(`\nwarnings:`);
  for (const [id, w] of warnings) console.log(`  ${id}: ${w}`);
}
console.log(`\nnext: pnpm --dir app/core registry build ${dest}`);
process.exit(problems ? 1 : 0);
