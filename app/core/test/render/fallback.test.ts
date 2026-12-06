import { describe, expect, it } from 'vitest';
import { coverage } from '../../scripts/gen-coverage.ts';
import { getDot, type Bitmap1 } from '../../src/bitmap.ts';
import { COVERAGE } from '../../src/fonts/coverage.ts';
import { coverText, fontFor, fontStack, PLACEHOLDER } from '../../src/fonts/fallback.ts';
import { fontFamilyName, loadFonts, resolveFont, type FontFileResolver } from '../../src/fonts/load.ts';
import { FALLBACK_FONTS, FONTS, listFonts } from '../../src/fonts/registry.ts';
import { nodeCanvasFactory, nodeFontResolver } from '../../src/node/index.ts';
import { render } from '../../src/render/render.ts';
import type { TextElement } from '../../src/schema/elements.ts';
import type { Template } from '../../src/schema/template.ts';

const factory = nodeCanvasFactory();
const family = (id: string, w: number) => { const f = resolveFont(id, w); return fontFamilyName(f.id, f.weight); };
const tpl = (text: string, font?: string): Template => ({
  schema: 'p1l-template/1', id: 't', name: 'T', media: { size: '30x50' },
  elements: [{ id: 't', type: 'text', x: 10, y: 10, w: 360, h: 120, text, size: 48, ...(font ? { font } : {}) } as TextElement],
});
const draw = (text: string, font?: string, f = factory, fonts: FontFileResolver = nodeFontResolver) =>
  render(tpl(text, font), {}, { canvasFactory: f, fonts, mode: 'print' });
const dots = (bm: Bitmap1) => {
  let n = 0;
  for (let y = 0; y < bm.height; y++) for (let x = 0; x < bm.width; x++) n += getDot(bm, x, y);
  return n;
};

describe('font fallback', () => {
  it('coverage.ts is up to date with the font files (run `pnpm gen:coverage`)', () => {
    expect(COVERAGE).toEqual(coverage());
  });

  it('fallback fonts are not user-pickable', () => {
    expect(listFonts().map((f) => f.id)).toEqual(['inter', 'barlow-condensed', 'oswald', 'archivo-black', 'jetbrains-mono', 'roboto-slab', 'nunito']);
    for (const f of FALLBACK_FONTS) expect(FONTS.some((x) => x.id === f.id)).toBe(false);
  });

  it('every CSS font lists the face, then Inter (unless it is Inter), then the fallback fonts', () => {
    const fallbacks = '"p1l-noto-emoji-400", "p1l-noto-symbols2-400", "p1l-noto-symbols-400"';
    expect(fontStack('inter', 400, family)).toBe(`"p1l-inter-400", ${fallbacks}`);
    expect(fontStack('oswald', 700, family)).toBe(`"p1l-oswald-700", "p1l-inter-700", ${fallbacks}`);
  });

  it('every font chain has the placeholder and the ellipsis', () => {
    for (const f of FONTS) {
      expect(fontFor(PLACEHOLDER.codePointAt(0)!, f.id), f.id).toBeDefined();
      expect(fontFor(0x2026, f.id), f.id).toBeDefined();
    }
  });

  it('coverText keeps what the fonts have, normalizes, and replaces or drops the rest', () => {
    expect(coverText('Fragile ✓ ★ → 😀', 'inter')).toBe('Fragile ✓ ★ → 😀');
    expect(coverText('Cafe\u0301', 'inter')).toBe('Café'); // NFC
    expect(coverText('⚠\uFE0F ⚠\uFE0E', 'inter')).toBe('⚠ ⚠'); // presentation selectors go
    expect(coverText('👩\u200D💻 👍🏽 🇺🇸', 'inter')).toBe('👩\u200D💻 👍🏽 🇺🇸'); // joiners, skin tones, flags stay
    expect(coverText('漢字 ok', 'inter')).toBe(`${PLACEHOLDER}${PLACEHOLDER} ok`);
    expect(coverText('a\u2060b', 'inter')).toBe('ab'); // invisible and in no font: dropped, not boxed
  });

  it('a character the font lacks comes from Inter or a fallback font, never the system', async () => {
    const cases: [string, string, string][] = [
      ['😀', 'inter', 'noto-emoji'], ['👩\u200D💻', 'inter', 'noto-emoji'], ['👍🏽', 'inter', 'noto-emoji'], ['⚠', 'inter', 'noto-emoji'],
      ['✓', 'inter', 'noto-symbols2'], ['★', 'inter', 'noto-symbols2'], ['①', 'inter', 'noto-symbols'],
      ['℃', 'barlow-condensed', 'inter'], ['→', 'oswald', 'inter'],
    ];
    await loadFonts(factory, nodeFontResolver, [
      ...FONTS.map((f) => ({ id: f.id, weight: 400 })), ...FALLBACK_FONTS.map((f) => ({ id: f.id, weight: f.weight })),
    ]);
    const pixels = (font: string, s: string) => {
      const g = factory.create(120, 80).getContext('2d')!;
      g.font = font;
      g.fillText(s, 10, 60);
      return g.getImageData(0, 0, 120, 80).data;
    };
    for (const [s, id, from] of cases) {
      expect(fontFor(s.codePointAt(0)!, id), s).toBe(from);
      const fromFb = FALLBACK_FONTS.find((f) => f.id === from);
      const single = `48px "${fromFb ? fontFamilyName(fromFb.id, fromFb.weight) : family(from, 400)}"`;
      expect(pixels(`48px ${fontStack(id, 400, family)}`, s), s).toEqual(pixels(single, s));
    }
  });

  it('emoji and symbols print with ink', async () => {
    for (const s of ['😀', '👩\u200D💻', '✓', '★', '→', '⚠', '①']) {
      const r = await draw(s);
      expect(r.text.get('t')!.ink, s).not.toBeNull();
      expect(dots(r.bitmap), s).toBeGreaterThan(50);
    }
  });

  it('VS16 does not switch to a colour emoji font', async () => {
    expect((await draw('⚠\uFE0F')).bitmap).toEqual((await draw('⚠')).bitmap);
  });

  it('a character no bundled font has prints as the placeholder', async () => {
    const cjk = await draw('漢');
    expect(dots(cjk.bitmap)).toBeGreaterThan(50);
    expect(cjk.bitmap).toEqual((await draw(PLACEHOLDER)).bitmap);
  });

  it('render loads only the fallback fonts the text needs', async () => {
    const requested = async (text: string) => {
      const files: string[] = [];
      const counting: FontFileResolver = (file) => { files.push(file); return nodeFontResolver(file); };
      await draw(text, undefined, nodeCanvasFactory(), counting);
      return files.filter((f) => f.startsWith('noto-'));
    };
    expect(await requested('PIPE L-001')).toEqual([]);
    expect(await requested('Hot 😀')).toEqual(['noto-emoji-400.woff2']);
    expect((await requested('✓ ① 漢')).sort()).toEqual(['noto-symbols-400.woff2', 'noto-symbols2-400.woff2']);
  });
});
