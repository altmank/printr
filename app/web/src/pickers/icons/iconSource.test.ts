import { AlertTriangle, icons } from 'lucide-react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { mergeHits } from './categories';
import { buildLayout, moveIndex, visibleRange } from './gridLayout';
import {
  createIconSource,
  displayName,
  matchRank,
  normalizeQuery,
  parseIconId,
  pascalToKebab,
  plainSetName,
  shortSetName,
  Rank,
  rankIcons,
  type IconSource,
} from './iconSource';
import { lucideSource } from './lucideSource';
import { parseRecents, pushRecent, RECENTS_MAX } from './recents';
import { inkOf, sizeSvg } from './rasterize';

describe('pascalToKebab', () => {
  it.each([
    ['TriangleAlert', 'triangle-alert'],
    ['ArrowDownAZ', 'arrow-down-a-z'],
    ['CalendarX2', 'calendar-x-2'],
    ['Grid2x2Check', 'grid-2x2-check'],
    ['Clock10', 'clock-10'],
    ['Move3d', 'move-3d'],
    ['ArrowUp01', 'arrow-up-0-1'],
  ])('%s → %s', (pascal, kebab) => expect(pascalToKebab(pascal)).toBe(kebab));

  it("matches lucide's own name for every icon (the name lucide puts in the svg class)", () => {
    const wrong = Object.entries(icons).flatMap(([pascal, component]) => {
      const markup = renderToStaticMarkup(createElement(component));
      const name = /class="lucide lucide-([\w-]+)/.exec(markup)?.[1];
      return name === pascalToKebab(pascal) ? [] : [`${pascal}: ${name} ≠ ${pascalToKebab(pascal)}`];
    });
    expect(wrong).toEqual([]);
  });
});

describe('ranking', () => {
  it('normalizes queries', () => {
    expect(normalizeQuery('  Arrow  Down ')).toBe('arrow-down');
    expect(normalizeQuery('lucide:Flame')).toBe('flame');
    expect(normalizeQuery('fire_extinguisher')).toBe('fire-extinguisher');
  });

  it('tiers: exact > prefix > word-prefix > substring', () => {
    expect(matchRank('flame', 'flame')).toBe(Rank.exact);
    expect(matchRank('flame-kindling', 'flame')).toBe(Rank.prefix);
    expect(matchRank('fire-extinguisher', 'ext')).toBe(Rank.wordPrefix);
    expect(matchRank('arrow-big-down', 'arrow-down')).toBe(Rank.wordPrefix); // all words present, any gap
    expect(matchRank('lightbulb', 'bulb')).toBe(Rank.substring);
    expect(matchRank('house', 'flame')).toBe(Rank.none);
    expect(matchRank('house', '')).toBe(Rank.none);
  });

  it('orders by tier, then shorter name, then alphabetically', () => {
    const entries = ['lightbulb', 'bulb-off', 'bulb', 'light-bulb-x', 'house'].map((name) => ({ name }));
    expect(rankIcons(entries, 'bulb').map((e) => e.name)).toEqual(['bulb', 'bulb-off', 'light-bulb-x', 'lightbulb']);
  });

  it('a name match beats an alias match of the same tier; aliases still find icons', () => {
    const entries = [
      { name: 'triangle-alert', aliases: ['alert-triangle'] },
      { name: 'alert-box' },
    ];
    expect(rankIcons(entries, 'alert').map((e) => e.name)).toEqual(['alert-box', 'triangle-alert']);
    expect(rankIcons(entries, 'alert-triangle').map((e) => e.name)).toEqual(['triangle-alert']);
  });

  it('honours the limit and returns nothing for an empty query', () => {
    const entries = ['a1', 'a2', 'a3'].map((name) => ({ name }));
    expect(rankIcons(entries, 'a', 2)).toHaveLength(2);
    expect(rankIcons(entries, '  ')).toEqual([]);
  });
});

describe('ids', () => {
  it('parses set:name', () => {
    expect(parseIconId('lucide:flame')).toEqual({ set: 'lucide', name: 'flame' });
    expect(parseIconId('flame')).toBeNull();
    expect(parseIconId('lucide:')).toBeNull();
  });
  it('makes display names', () => expect(displayName('triangle-alert')).toBe('Triangle alert'));
  it('makes set labels', () => {
    expect(plainSetName('Tabler Icons')).toBe('Tabler');
    expect(plainSetName('Icons')).toBe('Icons');
    expect(shortSetName('Lucide')).toBe('Lucide');
    expect(shortSetName('Tabler Icons')).toBe('Tabler');
    expect(shortSetName('Material Design Icons')).toBe('MDI');
  });
});

describe('createIconSource', () => {
  const fake = (prefix: string): IconSource => ({
    listIconSets: vi.fn(async () => [{ prefix, name: prefix, license: 'MIT', stroke: true, count: 1 }]),
    searchIcons: vi.fn(async () => [{ id: `${prefix}:x`, set: prefix, name: 'x' }]),
    getIconSvg: vi.fn(async (id: string) => `<svg data-id="${id}"/>`),
  });
  const failing: IconSource = {
    listIconSets: () => Promise.reject(new Error('not implemented')),
    searchIcons: () => Promise.reject(new Error('not implemented')),
    getIconSvg: () => Promise.reject(new Error('not implemented')),
  };

  it('uses the primary while it works and never loads the fallback', async () => {
    const load = vi.fn(async () => fake('fallback'));
    const source = createIconSource(fake('core'), load);
    expect((await source.listIconSets())[0]?.prefix).toBe('core');
    expect(load).not.toHaveBeenCalled();
  });

  it('switches to the fallback for good after the primary throws, loading it once', async () => {
    const load = vi.fn(async () => fake('fallback'));
    const source = createIconSource(failing, load);
    expect((await source.searchIcons('x'))[0]?.set).toBe('fallback');
    expect((await source.listIconSets())[0]?.prefix).toBe('fallback');
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('tracks which sets are loaded and loads each set once', async () => {
    const primary = fake('core');
    const source = createIconSource(primary, async () => fake('fallback'));
    const seen: ReadonlySet<string>[] = [];
    const unsubscribe = source.subscribeLoadedSets(() => seen.push(source.loadedSets()));
    expect(source.loadedSets().size).toBe(0);
    await Promise.all([source.loadIconSet('tabler'), source.loadIconSet('tabler')]);
    expect(primary.searchIcons).toHaveBeenCalledTimes(1);
    expect(primary.searchIcons).toHaveBeenCalledWith('', { sets: ['tabler'], limit: 1 });
    await source.getIconSvg('mdi:x');
    await source.searchIcons('x'); // no sets named: nothing new is known to be loaded
    expect([...source.loadedSets()]).toEqual(['tabler', 'mdi']);
    expect(seen).toHaveLength(2);
    unsubscribe();
    await source.searchIcons('x', { sets: ['lucide'] });
    expect(seen).toHaveLength(2);
  });

  it('caches svgs and exposes them synchronously', async () => {
    const primary = fake('core');
    const source = createIconSource(primary, async () => fake('fallback'));
    expect(source.peekIconSvg('core:x')).toBeUndefined();
    await source.getIconSvg('core:x');
    await source.getIconSvg('core:x');
    expect(primary.getIconSvg).toHaveBeenCalledTimes(1);
    expect(source.peekIconSvg('core:x')).toBe('<svg data-id="core:x"/>');
  });
});

describe('lucideSource', () => {
  it('lists one ISC set and finds flame first for "flame"', async () => {
    const [set] = await lucideSource.listIconSets();
    expect(set).toMatchObject({ prefix: 'lucide', license: 'ISC' });
    expect(set?.count).toBeGreaterThan(1000);
    expect((await lucideSource.searchIcons('flame'))[0]?.id).toBe('lucide:flame');
  });
  it('finds renamed icons by their old name', async () => {
    const canonical = /lucide-([\w-]+)/.exec(renderToStaticMarkup(createElement(AlertTriangle)))?.[1];
    expect(canonical).not.toBe('alert-triangle');
    const hits = await lucideSource.searchIcons('alert-triangle');
    expect(hits[0]?.id).toBe(`lucide:${canonical}`);
  });
  it('respects the set filter and returns svg markup', async () => {
    expect(await lucideSource.searchIcons('flame', { sets: ['mdi'] })).toEqual([]);
    expect(await lucideSource.getIconSvg('lucide:flame')).toMatch(/^<svg[^>]*xmlns="http:\/\/www.w3.org\/2000\/svg"/);
    expect(await lucideSource.getIconSvg('lucide:no-such-icon')).toBeNull();
    expect(await lucideSource.getIconSvg('mdi:flame')).toBeNull();
  });
});

describe('recents', () => {
  it('moves to the front without duplicates and caps the list', () => {
    expect(pushRecent(['a:1', 'a:2'], 'a:2')).toEqual(['a:2', 'a:1']);
    const many = Array.from({ length: RECENTS_MAX }, (_, i) => `a:${i}`);
    expect(pushRecent(many, 'a:new')).toHaveLength(RECENTS_MAX);
  });
  it('reads malformed storage as empty', () => {
    expect(parseRecents('{oops')).toEqual([]);
    expect(parseRecents('{"a":1}')).toEqual([]);
    expect(parseRecents('["lucide:flame", 3, "bad"]')).toEqual(['lucide:flame']);
  });
});

describe('category merge', () => {
  it('keeps the first appearance of each id', () => {
    expect(mergeHits([[{ id: 'a' }, { id: 'b' }], [{ id: 'b' }, { id: 'c' }]]).map((h) => h.id)).toEqual(['a', 'b', 'c']);
  });
});

describe('grid layout', () => {
  const sections = [
    { key: 'recent', label: 'Recent', ids: ['r1', 'r2'] },
    { key: 'results', label: 'All icons', ids: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] },
  ];
  const layout = buildLayout(sections, 3, 50, 20);

  it('flattens sections into header and icon rows', () => {
    expect(layout.rows.map((r) => r.kind)).toEqual(['header', 'icons', 'header', 'icons', 'icons', 'icons']);
    expect(layout.height).toBe(20 + 50 + 20 + 50 * 3);
    expect(layout.iconRows).toBe(4);
  });

  it('windows rows with overscan', () => {
    expect(visibleRange(layout, 0, 60, 0)).toEqual([0, 1]);
    expect(visibleRange(layout, 100, 50, 1)).toEqual([2, 5]);
  });

  it('moves up and down by column, skipping headers and clamping to short rows', () => {
    expect(moveIndex(layout, 1, 'down')).toBe(3); // r2 (col 1) → b
    expect(moveIndex(layout, 3, 'up')).toBe(1);
    expect(moveIndex(layout, 7, 'down')).toBe(8); // f (col 2) → g, the only item in the last row
    expect(moveIndex(layout, 8, 'down')).toBe(8);
    expect(moveIndex(layout, 0, 'left')).toBe(0);
    expect(moveIndex(layout, 3, 'end')).toBe(8);
    expect(moveIndex(layout, 3, 'pageDown', 2)).toBe(8);
  });
});

describe('rasterize helpers', () => {
  it('sets the root svg size', () => {
    expect(sizeSvg('<svg width="24" height="24" viewBox="0 0 24 24"><path/></svg>', 64)).toBe(
      '<svg width="64" height="64" viewBox="0 0 24 24"><path/></svg>',
    );
  });
  it('counts dark, opaque pixels as ink', () => {
    expect(inkOf(0, 0, 0, 255)).toBe(1);
    expect(inkOf(0, 0, 0, 0)).toBe(0);
    expect(inkOf(255, 255, 255, 255)).toBe(0);
  });
});
