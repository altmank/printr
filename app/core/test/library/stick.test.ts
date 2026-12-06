/**
 * No bundled template may print a full-width black band at any size it supports: those make vinyl labels stick
 * on the P1L (docs/hardware.md, "Stall after a heavy band"). Renders every template in library/ with its first
 * sample (or its defaults) at its own size and every size in `media.supports`.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { fileAssetResolver, loadLibrary, nodeCanvasFactory, nodeFontResolver } from '../../src/node/index.ts';
import { render } from '../../src/render/render.ts';
import { MEDIA_SIZES } from '../../src/schema/media.ts';
import { parseTemplate } from '../../src/schema/validate.ts';

const root = fileURLToPath(new URL('../../../../library/', import.meta.url));
const library = loadLibrary(root);
const factory = nodeCanvasFactory();
const NOW = new Date(2026, 0, 15, 10, 30);

/**
 * Templates still flagged under the 55% rule while p1-content redesigns them. These run as expected failures; when
 * one is fixed its test fails, so remove it here. TODO(p1-content redesign): this list must end up empty.
 */
const PENDING_REDESIGN = new Set([
  'kitchen/pantry-jar.json',
  'kitchen/pantry-notes-tall.json',
  'shipping/open-first.json',
  'storage/shelf-sign-tall.json',
  'workshop/tool-shadow.json',
]);

function templateFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? templateFiles(join(dir, e.name)) : e.name.endsWith('.json') ? [join(dir, e.name)] : []);
}

describe('bundled templates have no full-width black bands', () => {
  for (const file of templateFiles(join(root, 'templates'))) {
    const name = relative(join(root, 'templates'), file).split(sep).join('/');
    (PENDING_REDESIGN.has(name) ? it.fails : it)(name, async () => {
      const parsed = parseTemplate(JSON.parse(readFileSync(file, 'utf8')));
      if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
      const t = parsed.value;
      const supports = t.media.supports === 'any' ? Object.keys(MEDIA_SIZES) : t.media.supports ?? [];
      const sizes: Array<string | undefined> = [undefined, ...supports.filter((s) => s !== t.media.size)];
      const flagged: string[] = [];
      for (const size of sizes) {
        const { stickRisk } = await render(t, t.samples?.[0]?.values ?? {}, {
          canvasFactory: factory, fonts: nodeFontResolver, assets: fileAssetResolver(root),
          getLayout: library.getLayout, getComponent: library.getComponent, mode: 'print', resolve: { now: NOW },
          ...(size ? { media: size } : {}),
        });
        for (const b of stickRisk.bands) flagged.push(`${size ?? 'own size'}: rows ${b.y0}-${b.y1 - 1}`);
      }
      expect(flagged).toEqual([]);
    });
  }
});
