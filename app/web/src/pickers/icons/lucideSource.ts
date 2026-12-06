/**
 * Fallback icon source: lucide-react's full icon set, used until core's bundled sets land (M2). Loaded with a dynamic
 * import by `iconSource.ts`, so the whole set (and react-dom/server) stays out of the main bundle.
 */
import * as lucide from 'lucide-react';
import { icons, type LucideIcon } from 'lucide-react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { parseIconId, pascalToKebab, rankIcons, type IconSource, type RankEntry } from './iconSource';

const PREFIX = 'lucide';

interface Entry extends RankEntry {
  readonly component: LucideIcon;
  readonly aliases: string[];
}

function buildEntries(): { list: Entry[]; byName: Map<string, Entry> } {
  const byComponent = new Map<unknown, Entry>();
  for (const [pascal, component] of Object.entries(icons)) {
    byComponent.set(component, { name: pascalToKebab(pascal), component, aliases: [] });
  }
  // The package also exports old names (AlertTriangle → triangle-alert) as the same component: keep them as aliases.
  for (const [exportName, value] of Object.entries(lucide)) {
    const entry = byComponent.get(value);
    if (!entry || exportName.startsWith('Lucide') || exportName.endsWith('Icon')) continue;
    const alias = pascalToKebab(exportName);
    if (alias !== entry.name && !entry.aliases.includes(alias)) entry.aliases.push(alias);
  }
  const list = [...byComponent.values()].sort((a, b) => a.name.localeCompare(b.name));
  return { list, byName: new Map(list.map((e) => [e.name, e])) };
}

const { list, byName } = buildEntries();

const hit = (e: Entry) => ({ id: `${PREFIX}:${e.name}`, set: PREFIX, name: e.name });

export const lucideSource: IconSource = {
  async listIconSets() {
    return [{ prefix: PREFIX, name: 'Lucide', license: 'ISC', stroke: true, count: list.length }];
  },
  async searchIcons(query, options = {}) {
    if (options.sets && !options.sets.includes(PREFIX)) return [];
    const limit = options.limit ?? 60;
    const ranked = query.trim() ? rankIcons(list, query, limit) : list.slice(0, limit);
    return ranked.map(hit);
  },
  async getIconSvg(id, options = {}) {
    const parsed = parseIconId(id);
    const entry = parsed?.set === PREFIX ? byName.get(parsed.name) : undefined;
    if (!entry) return null;
    return renderToStaticMarkup(
      createElement(entry.component, { size: 24, color: 'black', strokeWidth: options.strokeWidth ?? 2 }),
    );
  },
};
