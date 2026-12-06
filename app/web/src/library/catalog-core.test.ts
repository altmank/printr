import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FONTS, parseLayout, parseTemplate, type Layout, type RegistryEntry, type Template } from '@p1l/core';
import { describe, expect, it, vi } from 'vitest';
import { buildCatalog, mergeRegistry } from './catalog-core';

const ROOT = '/lib/';

function tpl(id: string, name: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { schema: 'p1l-template/1', id, name, media: { size: '30x50' }, elements: [], ...extra };
}

function index(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { schema: 'p1l-library/1', name: 'Test library', categories: [], templates: [], ...extra };
}

describe('buildCatalog without an index', () => {
  it('derives entries and title-cased categories from the templates', () => {
    const warn = vi.fn();
    const cat = buildCatalog(
      {
        [`${ROOT}templates/zeta.json`]: tpl('kitchen/zeta', 'Zeta', { category: 'kitchen', tags: ['jar'] }),
        [`${ROOT}templates/alpha.json`]: tpl('garden/alpha', 'Alpha', { category: 'garden-tools', description: 'Seeds' }),
        [`${ROOT}templates/beta.json`]: tpl('misc/beta', 'Beta'),
      },
      ROOT,
      warn,
    );
    expect(warn).not.toHaveBeenCalled();
    expect(cat.name).toBe('Library');
    expect(cat.templates.map((e) => e.id)).toEqual(['garden/alpha', 'misc/beta', 'kitchen/zeta']);
    expect(cat.categories).toEqual([
      { id: 'garden-tools', name: 'Garden Tools' },
      { id: 'kitchen', name: 'Kitchen' },
    ]);
    const zeta = cat.templates.find((e) => e.id === 'kitchen/zeta');
    expect(zeta).toMatchObject({ name: 'Zeta', category: 'kitchen', tags: ['jar'], sizeKey: '30x50', featured: false });
    expect(cat.templates.find((e) => e.id === 'misc/beta')?.category).toBeUndefined();
    expect(cat.templates.find((e) => e.id === 'garden/alpha')?.description).toBe('Seeds');
  });
});

describe('buildCatalog with an index', () => {
  const modules = {
    [`${ROOT}index.json`]: index({
      name: 'House library',
      categories: [
        { id: 'storage', name: 'Storage & Inventory', icon: 'lucide:box', order: 2 },
        { id: 'kitchen', name: 'Pantry & Kitchen', icon: 'lucide:cooking-pot', description: 'Jars and tubs', order: 1 },
        { id: 'unused', name: 'Nothing here', order: 0 },
      ],
      templates: [
        { id: 'storage/bin', path: 'templates/bin.json', name: 'Bin (indexed name)', category: 'storage', order: 2 },
        { id: 'kitchen/jar', path: './templates/jar.json', name: 'Jar', category: 'kitchen', featured: true, order: 5, tags: ['fifo'] },
        { id: 'storage/shelf', path: 'templates/shelf.json', name: 'Shelf', category: 'storage', order: 1 },
      ],
    }),
    [`${ROOT}templates/bin.json`]: tpl('storage/bin', 'Bin', { category: 'storage' }),
    [`${ROOT}templates/jar.json`]: tpl('kitchen/jar', 'Jar', { category: 'kitchen', tags: ['jar'] }),
    [`${ROOT}templates/shelf.json`]: tpl('storage/shelf', 'Shelf', { category: 'storage' }),
    [`${ROOT}templates/extra.json`]: tpl('office/extra', 'Extra', { category: 'office' }),
  };

  it('orders featured first, then by index order, and uses the index metadata', () => {
    const warn = vi.fn();
    const cat = buildCatalog(modules, ROOT, warn);
    expect(warn).not.toHaveBeenCalled();
    expect(cat.name).toBe('House library');
    expect(cat.templates.map((e) => e.id)).toEqual(['kitchen/jar', 'storage/shelf', 'storage/bin', 'office/extra']);
    const jar = cat.templates[0];
    expect(jar).toMatchObject({ featured: true, order: 5, tags: ['fifo'] });
    expect(cat.templates.find((e) => e.id === 'storage/bin')?.name).toBe('Bin (indexed name)');
  });

  it('maps categories in index order, drops empty ones and appends unknown ones', () => {
    const cat = buildCatalog(modules, ROOT, vi.fn());
    expect(cat.categories).toEqual([
      { id: 'kitchen', name: 'Pantry & Kitchen', icon: 'lucide:cooking-pot', description: 'Jars and tubs' },
      { id: 'storage', name: 'Storage & Inventory', icon: 'lucide:box' },
      { id: 'office', name: 'Office' },
    ]);
  });

  it('still lists templates the index does not know, after the indexed ones', () => {
    const cat = buildCatalog(modules, ROOT, vi.fn());
    const extra = cat.templates.at(-1);
    expect(extra).toMatchObject({ id: 'office/extra', featured: false, order: Number.MAX_SAFE_INTEGER });
  });

  it('warns about index entries without a valid template', () => {
    const warn = vi.fn();
    const cat = buildCatalog(
      { [`${ROOT}index.json`]: index({ templates: [{ id: 'gone/missing', path: 'templates/missing.json', name: 'Missing' }] }) },
      ROOT,
      warn,
    );
    expect(cat.templates).toHaveLength(0);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('gone/missing'));
  });
});

describe('buildCatalog with invalid content', () => {
  it('skips invalid templates and layouts with a warning and keeps the rest', () => {
    const warn = vi.fn();
    const cat = buildCatalog(
      {
        [`${ROOT}templates/good.json`]: tpl('basics/good', 'Good'),
        [`${ROOT}templates/bad-media.json`]: tpl('basics/bad-media', 'Bad media', { media: { size: '99x99' } }),
        [`${ROOT}templates/bad-zone.json`]: tpl('basics/bad-zone', 'Bad zone', {
          elements: [{ id: 't', type: 'text', text: 'x', zone: 'nowhere' }],
        }),
        [`${ROOT}layouts/bad.json`]: { schema: 'p1l-layout/1', id: 'layouts/bad', name: 'Bad', media: { size: '30x50' }, zones: [] },
        [`${ROOT}icons/meta.json`]: { not: 'library content' },
      },
      ROOT,
      warn,
    );
    expect(cat.templates.map((e) => e.id)).toEqual(['basics/good']);
    expect(cat.layouts.size).toBe(0);
    expect(warn).toHaveBeenCalledTimes(3);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('bad-media.json'));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('no zone "nowhere"'));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('layouts/bad.json'));
  });

  it('warns about an invalid index and falls back to deriving entries', () => {
    const warn = vi.fn();
    const cat = buildCatalog(
      { [`${ROOT}index.json`]: { schema: 'p1l-library/1' }, [`${ROOT}templates/a.json`]: tpl('basics/a', 'A') },
      ROOT,
      warn,
    );
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('invalid index'));
    expect(cat.templates.map((e) => e.id)).toEqual(['basics/a']);
  });
});

describe('bundled samples', () => {
  const dir = join(dirname(fileURLToPath(import.meta.url)), 'samples');
  const modules: Record<string, unknown> = {};
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.json'))) {
    modules[`./samples/${f}`] = JSON.parse(readFileSync(join(dir, f), 'utf8')) as unknown;
  }

  it('all parse into 9 templates and 4 layouts with no warnings', () => {
    const warn = vi.fn();
    const cat = buildCatalog(modules, './samples/', warn);
    expect(warn).not.toHaveBeenCalled();
    expect(cat.templates).toHaveLength(9);
    expect(cat.layouts.size).toBe(4);
  });

  it('are clean under core validation: no issues at all, bundled fonts only', () => {
    const layouts = new Map<string, Layout>();
    for (const json of Object.values(modules)) {
      const r = parseLayout(json);
      if (r.ok) layouts.set(r.value.id, r.value);
    }
    const opts = { getLayout: (id: string) => layouts.get(id), getComponent: () => undefined, fonts: FONTS.map((f) => f.id) };
    for (const [path, json] of Object.entries(modules)) {
      const r = (json as { schema: string }).schema === 'p1l-layout/1' ? parseLayout(json) : parseTemplate(json, opts);
      expect({ path, issues: r.issues }).toEqual({ path, issues: [] });
    }
  });

  it('cover every field type, the tall and a custom media size, layouts and absolute placement', () => {
    const cat = buildCatalog(modules, './samples/', vi.fn());
    const fields = cat.templates.flatMap((e) => e.template.fields ?? []);
    expect(new Set(fields.map((f) => f.type))).toEqual(
      new Set(['text', 'multiline', 'number', 'date', 'choice', 'counter', 'boolean']),
    );
    const choices = fields.filter((f) => f.type === 'choice');
    expect(choices.some((f) => f.options.length <= 4)).toBe(true);
    expect(choices.some((f) => f.options.length > 4)).toBe(true);
    expect(cat.templates.filter((e) => e.sizeKey === '50x80').length).toBeGreaterThanOrEqual(2);
    expect(cat.templates.filter((e) => e.sizeKey === '40x60')).toHaveLength(1);
    const withLayout = cat.templates.filter((e) => e.template.layout);
    expect(withLayout.length).toBeGreaterThanOrEqual(3);
    for (const e of withLayout) expect(cat.layouts.has(e.template.layout ?? '')).toBe(true);
    expect(cat.templates.length - withLayout.length).toBeGreaterThanOrEqual(1);
    for (const e of cat.templates) {
      expect(e.template.samples?.length).toBeGreaterThanOrEqual(1);
      expect(e.category).toBeTruthy();
      expect(e.template.id.startsWith(`${e.category}/`)).toBe(true);
    }
  });
});

describe('mergeRegistry', () => {
  const t = (id: string, name: string, category?: string): Template => ({
    schema: 'p1l-template/1', id, name, media: { size: '30x50' }, elements: [], ...(category ? { category } : {}),
  });
  const base = { ...buildCatalog({ '/lib/templates/a.json': t('kitchen/jar', 'Jar', 'kitchen') }, '/lib/', () => {}), usingSamples: false };
  const docs: Record<string, Template> = {
    'kitchen/jar': t('kitchen/jar', 'Remote jar', 'kitchen'),
    'garden/seed': t('garden/seed', 'Seed', 'garden'),
  };
  const entry = (kind: 'template' | 'layout', id: string, extra: Partial<RegistryEntry> = {}): RegistryEntry =>
    ({ kind, id, schema: `p1l-${kind}/1`, path: `${kind}s/${id}.json`, sha256: '0', bytes: 1, ...extra }) as RegistryEntry;
  const reg = {
    categories: [{ id: 'garden', name: 'Garden & seeds' }],
    entries: [
      { source: 'team', entry: entry('template', 'kitchen/jar') },
      { source: 'team', entry: entry('template', 'garden/seed', { title: 'Seed packet' }) },
      { source: 'team', entry: entry('template', 'gone/missing') },
      { source: 'team', entry: entry('layout', 'layouts/x') },
    ],
    getTemplate: (id: string) => docs[id],
  };

  it('keeps bundled ids, adds the rest with entry titles and their source, and names new categories', () => {
    const m = mergeRegistry(base, reg, (id) => (id === 'team' ? 'team/labels' : id));
    expect(m.templates.map((e) => [e.id, e.name, e.source?.name])).toEqual([
      ['kitchen/jar', 'Jar', undefined],
      ['garden/seed', 'Seed packet', 'team/labels'],
    ]);
    expect(m.categories.map((c) => c.name)).toEqual(['Kitchen', 'Garden & seeds']);
  });

  it('returns the bundled catalog unchanged without a registry', () => {
    expect(mergeRegistry(base, null, String)).toBe(base);
  });
});
