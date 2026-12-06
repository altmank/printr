import { describe, expect, it } from 'vitest';
import { getIconSvg, listIconSets, resolveIconId, searchIcons } from '../../src/icons/icons.ts';

describe('icon library', () => {
  it('lists the three bundled sets with licences', async () => {
    const sets = await listIconSets();
    expect(sets.map((s) => [s.prefix, s.license, s.stroke])).toEqual([['lucide', 'ISC', true], ['tabler', 'MIT', true], ['mdi', 'Apache-2.0', false]]);
    for (const s of sets) expect(s.count).toBeGreaterThan(1000);
  });

  it('resolves aliases to canonical ids', async () => {
    expect(await resolveIconId('lucide:home')).toBe('lucide:house');
    expect(await resolveIconId('lucide:house')).toBe('lucide:house');
    expect(await resolveIconId('mdi:flash')).toBe('mdi:flash');
    expect(await resolveIconId('mdi:no-such-icon')).toBeNull();
    expect(await resolveIconId('nope:home')).toBeNull();
    expect(await resolveIconId('home')).toBeNull();
  });

  it('ranks exact > prefix > word > substring, aliases map to canonical ids', async () => {
    const ids = (await searchIcons('home', { limit: 30 })).map((h) => h.id);
    expect(ids.slice(0, 3).sort()).toEqual(['lucide:house', 'mdi:home', 'tabler:home']);
    expect(new Set(ids).size).toBe(ids.length);
    const fire = (await searchIcons('fire', { sets: ['mdi'], limit: 200 })).map((h) => h.name);
    expect(fire[0]).toBe('fire');
    expect(fire.indexOf('fire-alert')).toBeLessThan(fire.indexOf('campfire')); // word/prefix before substring
    const words = (await searchIcons('arrow right', { sets: ['lucide'], limit: 5 })).map((h) => h.name);
    expect(words[0]).toBe('arrow-right');
  });

  it('searches mdi category tags and respects sets/limit', async () => {
    const hits = await searchIcons('agriculture', { sets: ['mdi'], limit: 20 });
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((h) => h.set === 'mdi' && h.id === `mdi:${h.name}`)).toBe(true);
    expect(await searchIcons('zzzqqq')).toEqual([]);
  });

  it('empty query lists popular label icons', async () => {
    const hits = await searchIcons('', { limit: 12 });
    expect(hits).toHaveLength(12);
    expect(hits[0]!.id).toBe('lucide:house');
  });

  it('getIconSvg: standalone black SVG, strokeWidth override on stroke sets only, null for unknown', async () => {
    const svg = (await getIconSvg('lucide:home', { strokeWidth: 3 }))!;
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"[^>]* width="24" height="24" viewBox="0 0 24 24"/);
    expect(svg).toContain('stroke-width="3"');
    expect(svg).not.toContain('currentColor');
    expect(svg).toContain('stroke="#000"');
    expect(await getIconSvg('mdi:flash', { strokeWidth: 3 })).not.toContain('stroke-width');
    expect(await getIconSvg('mdi:flash', { width: 40, height: 40 })).toContain('width="40" height="40"');
    expect(await getIconSvg('lucide:nope')).toBeNull();
  });
});
