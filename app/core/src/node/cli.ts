/**
 * Render a template to PNG from the command line.
 *
 *   pnpm --dir app/core render <template.json> [options]
 *
 *   --set field=value   a field value (repeatable). Applied over --sample.
 *   --sample NAME       start from a named sample in the template (default: none, so field defaults apply)
 *   --media KEY|WxL     render at another size: a preset key (30x50, 50x80, 40x60) or width x length in mm (e.g. 40x60)
 *   --out FILE          output PNG (default: <template name>.png in the current folder)
 *   --scale N           preview scale (default 4)
 *   --print             write the exact 1-bit print image (1 dot = 1 pixel); ignores --scale
 *   --smooth            anti-aliased design view instead of crisp dots
 *   --library DIR       library root for layouts, components and assets (default: nearest folder with a library index.json)
 *   --now YYYY-MM-DD    fix the clock for {today} and date defaults
 *
 * Paths are relative to the folder the command was typed in (pnpm sets INIT_CWD), e.g. from the repo root:
 *   pnpm --dir app/core render library/templates/storage/bin-qr.json --sample Long --out bin.png
 *
 * Exit code 1 when the template does not parse or has errors; warnings are printed but still render.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { render } from '../render/render.ts';
import { parseTemplate, type Issue } from '../schema/validate.ts';
import type { FieldValues } from '../schema/fields.ts';
import { MEDIA_SIZES, type MediaSpec } from '../schema/media.ts';
import { fileAssetResolver, nodeCanvasFactory, nodeFontResolver } from './index.ts';
import { findLibraryRoot, loadLibrary } from './library.ts';

const USAGE = 'usage: render <template.json> [--set f=v]... [--sample NAME] [--media KEY|WxL] [--out FILE] [--scale N] [--print] [--smooth] [--library DIR] [--now YYYY-MM-DD]';

function fail(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

function printIssues(issues: readonly Issue[], where: string): void {
  for (const i of issues) process.stderr.write(`${where}: ${i.severity}: ${i.path ? `${i.path}: ` : ''}${i.message}\n`);
}

/** `40x60` → custom mm size unless it names a known preset; anything else is a preset key. */
function mediaArg(arg: string): MediaSpec | string {
  const m = /^(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)$/.exec(arg);
  return m && !(arg in MEDIA_SIZES) ? { widthMm: Number(m[1]), lengthMm: Number(m[2]) } : arg;
}

async function main(): Promise<void> {
  const { values: opt, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      set: { type: 'string', multiple: true },
      sample: { type: 'string' },
      media: { type: 'string' },
      out: { type: 'string' },
      scale: { type: 'string' },
      print: { type: 'boolean' },
      smooth: { type: 'boolean' },
      library: { type: 'string' },
      now: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (opt.help) {
    process.stdout.write(`${USAGE}\n`);
    return;
  }
  const file = positionals[0];
  if (!file || positionals.length > 1) fail(USAGE);
  // pnpm --dir runs the script inside app/core; resolve user paths against where the command was typed.
  const cwd = process.env.INIT_CWD ?? process.cwd();
  const templatePath = resolve(cwd, file);

  const libRoot = opt.library ? resolve(cwd, opt.library) : findLibraryRoot(dirname(templatePath));
  const library = libRoot ? loadLibrary(libRoot) : undefined;
  for (const p of library?.problems ?? []) printIssues(p.issues, p.file);

  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(templatePath, 'utf8'));
  } catch (e) {
    fail(`${file}: ${(e as Error).message}`);
  }
  const parsed = parseTemplate(raw, { getLayout: library?.getLayout, getComponent: library?.getComponent });
  printIssues(parsed.issues, file);
  if (!parsed.ok) process.exit(1);
  const template = parsed.value;

  const values: Record<string, FieldValues[string]> = {};
  if (opt.sample) {
    const sample = template.samples?.find((s) => s.name === opt.sample);
    if (!sample) fail(`no sample "${opt.sample}" (have: ${(template.samples ?? []).map((s) => s.name).join(', ') || 'none'})`);
    Object.assign(values, sample.values);
  }
  for (const kv of opt.set ?? []) {
    const eq = kv.indexOf('=');
    if (eq < 1) fail(`--set expects field=value, got "${kv}"`);
    values[kv.slice(0, eq)] = kv.slice(eq + 1).replaceAll('\\n', '\n');
  }

  let now: Date | undefined;
  if (opt.now) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(opt.now);
    if (!m) fail('--now expects YYYY-MM-DD');
    now = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }
  const scale = opt.scale === undefined ? 4 : Number(opt.scale);
  if (!Number.isInteger(scale) || scale < 1 || scale > 16) fail('--scale expects an integer 1-16');

  const result = await render(template, values, {
    canvasFactory: nodeCanvasFactory(),
    fonts: nodeFontResolver,
    assets: fileAssetResolver(libRoot ?? dirname(templatePath)),
    getLayout: library?.getLayout,
    getComponent: library?.getComponent,
    media: opt.media ? mediaArg(opt.media) : undefined,
    mode: opt.print ? 'print' : 'preview',
    scale,
    smooth: opt.smooth,
    resolve: now ? { now } : undefined,
  });
  printIssues([...result.layout.issues, ...result.issues], file);
  for (const b of result.stickRisk.bands) {
    process.stderr.write(`${file}: note: full-width black band, rows ${b.y0}-${b.y1 - 1}: vinyl labels may stick where it ends
`);
  }
  for (const id of result.layout.fields.missing) process.stderr.write(`${file}: warning: required field "${id}" is empty\n`);

  const out = resolve(cwd, opt.out ?? `${basename(templatePath, '.json')}.png`);
  mkdirSync(dirname(out), { recursive: true });
  const canvas = result.canvas as unknown as { toBuffer(mime: 'image/png'): Buffer };
  writeFileSync(out, canvas.toBuffer('image/png'));
  const m = result.layout.media;
  process.stdout.write(`${out} (${m.key} ${m.width}x${m.height} dots${opt.print ? '' : `, x${opt.smooth ? `${scale} smooth` : scale}`})\n`);
}

await main();
