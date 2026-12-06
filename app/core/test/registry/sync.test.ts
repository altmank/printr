import { describe, expect, it } from 'vitest';
import { memoryCache, type RegistryCache } from '../../src/registry/cache.ts';
import { sha256Hex, type RegistryEntry, type RegistryIndex } from '../../src/registry/format.ts';
import { preparePublish, publishIssues } from '../../src/registry/publish.ts';
import { checkRegistryFile } from '../../src/registry/check.ts';
import { loadCachedRegistry, syncRegistry, type RegistrySource } from '../../src/registry/sync.ts';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const enc = (v: unknown) => new TextEncoder().encode(typeof v === 'string' ? v : JSON.stringify(v));

const template = (id: string, extra: object = {}) => ({
  schema: 'p1l-template/1', id, name: id, media: { size: '30x50' },
  elements: [{ id: 'a', type: 'text', x: 0, y: 0, w: 100, h: 40, text: 'Hi' }], ...extra,
});
const component = (id: string) => ({
  schema: 'p1l-component/1', id, name: id, size: { w: 50, h: 20 }, elements: [{ id: 'r', type: 'rect', x: 0, y: 0, w: 50, h: 20 }],
});

type Files = Record<string, Uint8Array>;
const SCHEMAS = { template: 'p1l-template/1', component: 'p1l-component/1', layout: 'p1l-layout/1' } as const;

/** A fake HTTP registry: files by path; index.json is generated from `files` (or given). */
class FakeRegistry {
  files: Files = {};
  /** Overrides for index entries, by path (e.g. a wrong sha256). */
  patch: Record<string, Partial<RegistryEntry>> = {};
  categories: RegistryIndex['categories'] = [{ id: 'kitchen', name: 'Kitchen', order: 1 }];
  online = true;
  rawIndex: string | undefined;
  requests: string[] = [];
  readonly url: string;

  constructor(url: string) {
    this.url = url;
  }

  put(path: string, content: unknown): this {
    this.files[path] = content instanceof Uint8Array ? content : enc(content);
    return this;
  }

  async index(): Promise<RegistryIndex> {
    const entries: RegistryEntry[] = [];
    for (const [path, bytes] of Object.entries(this.files)) {
      if (path.startsWith('previews/')) continue;
      const ref = { path, sha256: await sha256Hex(bytes), bytes: bytes.length };
      const m = /^(templates|components|layouts)\/(.+)\.json$/.exec(path);
      const kind = m ? (({ templates: 'template', components: 'component', layouts: 'layout' }) as const)[m[1] as 'templates'] : 'asset';
      const preview = m && kind === 'template' ? `previews/${m[2]}.png` : undefined;
      const thumb = preview && this.files[preview] ? { path: preview, sha256: await sha256Hex(this.files[preview]), bytes: this.files[preview].length } : undefined;
      entries.push({ kind, ...ref, ...(m ? { id: m[2], schema: SCHEMAS[kind as 'template'] } : {}), ...(thumb ? { thumbnail: thumb } : {}), ...this.patch[path] });
    }
    return { schema: 'p1l-registry/1', name: this.url, generated: '2026-12-05T00:00:00Z', categories: this.categories, entries };
  }

  fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    if (!this.online) throw new TypeError('fetch failed');
    this.requests.push(url.slice(this.url.length));
    const path = url.slice(this.url.length);
    const body = path === 'index.json' ? (this.rawIndex !== undefined ? enc(this.rawIndex) : enc(await this.index())) : this.files[path];
    return body ? new Response(body as Uint8Array<ArrayBuffer>) : new Response('not found', { status: 404 });
  }) as typeof fetch;
}

/** Route fetches to several fake registries by URL prefix. */
function router(...regs: FakeRegistry[]): typeof fetch {
  return ((input: string | URL | Request, init?: RequestInit) => {
    const reg = regs.find((r) => String(input).startsWith(r.url));
    if (!reg) throw new TypeError('no route');
    return reg.fetch(input, init);
  }) as typeof fetch;
}

const src = (reg: FakeRegistry, id = 'main'): RegistrySource => ({ id, url: reg.url });
const sync = (reg: FakeRegistry, cache: RegistryCache) => syncRegistry([src(reg)], { cache, fetch: reg.fetch });

function seeded(): FakeRegistry {
  return new FakeRegistry('https://reg.test/')
    .put('templates/kitchen/jar.json', template('kitchen/jar'))
    .put('templates/kitchen/tin.json', template('kitchen/tin', { elements: [{ id: 'i', type: 'image', x: 0, y: 0, w: 20, h: 20, src: 'assets/flame.png' }] }))
    .put('components/bands/title.json', component('bands/title'))
    .put('templates/kitchen/box.json', template('kitchen/box', { elements: [{ id: 'c', type: 'component', ref: 'bands/title', x: 0, y: 0 }] }))
    .put('assets/flame.png', PNG)
    .put('previews/kitchen/jar.png', PNG);
}

describe('syncRegistry', () => {
  it('downloads and validates everything on first sync and serves it as a library', async () => {
    const reg = seeded();
    const cache = memoryCache();
    const lib = await sync(reg, cache);
    expect(lib.sources[0]).toMatchObject({ state: 'updated', downloaded: 5, rejected: [] }); // 6 files; the preview has the asset's bytes
    expect(lib.getTemplate('kitchen/jar')?.name).toBe('kitchen/jar');
    expect(lib.getComponent('bands/title')).toBeDefined();
    expect(lib.categories.map((c) => c.id)).toEqual(['kitchen']);
    expect(await lib.assets('main')('assets/flame.png')).toEqual(PNG);
    const jar = lib.entries.find((e) => e.entry.id === 'kitchen/jar')!;
    expect(await lib.thumbnail(jar)).toEqual(PNG);
  });

  it('fetches only the index when nothing changed, and only changed files otherwise', async () => {
    const reg = seeded();
    const cache = memoryCache();
    await sync(reg, cache);
    reg.requests = [];
    expect((await sync(reg, cache)).sources[0]).toMatchObject({ state: 'unchanged', downloaded: 0 });
    expect(reg.requests).toEqual(['index.json']);

    reg.put('templates/kitchen/jar.json', template('kitchen/jar', { name: 'Jar v2' }));
    reg.requests = [];
    const lib = await sync(reg, cache);
    expect(lib.sources[0]).toMatchObject({ state: 'updated', downloaded: 1 });
    expect(reg.requests).toEqual(['index.json', 'templates/kitchen/jar.json']);
    expect(lib.getTemplate('kitchen/jar')?.name).toBe('Jar v2');
  });

  it('rejects a bad file, keeps the rest, and keeps the last good version of it', async () => {
    const reg = seeded();
    const cache = memoryCache();
    await sync(reg, cache);
    reg.put('templates/kitchen/jar.json', { ...template('kitchen/jar'), elements: [{ id: 'a', type: 'bogus' }] });
    reg.put('templates/kitchen/new.json', '{ not json');
    reg.put('templates/kitchen/fresh.json', template('kitchen/fresh'));
    const lib = await sync(reg, cache);
    const rejected = Object.fromEntries(lib.sources[0]!.rejected.map((r) => [r.path, r.kept]));
    expect(rejected).toEqual({ 'templates/kitchen/jar.json': true, 'templates/kitchen/new.json': false });
    expect(lib.getTemplate('kitchen/jar')?.elements[0]).toMatchObject({ type: 'text' });
    expect(lib.getTemplate('kitchen/new')).toBeUndefined();
    expect(lib.getTemplate('kitchen/fresh')).toBeDefined();
  });

  it('rejects content that does not match its hash, size or id, and unsafe SVG', async () => {
    const reg = seeded()
      .put('templates/kitchen/wrongid.json', template('kitchen/other'))
      .put('assets/evil.svg', '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')
      .put('assets/ok.svg', '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h1"/></svg>');
    reg.patch['templates/kitchen/jar.json'] = { sha256: '0'.repeat(64) };
    reg.patch['templates/kitchen/tin.json'] = { bytes: 5 };
    const lib = await sync(reg, memoryCache());
    expect(lib.sources[0]!.rejected.map((r) => r.path).sort()).toEqual([
      'assets/evil.svg', 'templates/kitchen/jar.json', 'templates/kitchen/tin.json', 'templates/kitchen/wrongid.json',
    ]);
    expect(lib.getTemplate('kitchen/box')).toBeDefined();
    expect(await lib.readFile('main', 'assets/ok.svg')).toBeDefined();
  });

  it('rejects templates whose component or image asset was rejected or missing', async () => {
    const reg = seeded();
    reg.put('components/bands/title.json', { ...component('bands/title'), size: 'big' });
    delete reg.files['assets/flame.png'];
    const lib = await sync(reg, memoryCache());
    expect(lib.sources[0]!.rejected.map((r) => r.path).sort()).toEqual([
      'components/bands/title.json', 'templates/kitchen/box.json', 'templates/kitchen/tin.json',
    ]);
    expect(lib.getTemplate('kitchen/jar')).toBeDefined();
  });

  it('works offline and on a broken index from the cache, and loadCachedRegistry matches', async () => {
    const reg = seeded();
    const cache = memoryCache();
    await sync(reg, cache);
    reg.online = false;
    const offline = await sync(reg, cache);
    expect(offline.sources[0]).toMatchObject({ state: 'offline', generated: '2026-12-05T00:00:00Z' });
    expect(offline.getTemplate('kitchen/box')).toBeDefined();

    reg.online = true;
    reg.rawIndex = JSON.stringify({ schema: 'p1l-registry/9', entries: [] });
    const future = await sync(reg, cache);
    expect(future.sources[0]).toMatchObject({ state: 'error', error: 'unsupported registry format "p1l-registry/9"' });
    expect(future.getTemplate('kitchen/jar')).toBeDefined();

    const cached = await loadCachedRegistry([src(reg)], { cache });
    expect(cached.sources[0]!.state).toBe('cached');
    expect(cached.entries.map((e) => e.entry.path)).toEqual(offline.entries.map((e) => e.entry.path));
    expect(await cached.thumbnail(cached.entries.find((e) => e.entry.id === 'kitchen/jar')!)).toEqual(PNG);
  });

  it('serves nothing (without throwing) when offline with an empty cache', async () => {
    const reg = seeded();
    reg.online = false;
    const lib = await sync(reg, memoryCache());
    expect(lib.sources[0]!.state).toBe('offline');
    expect(lib.entries).toEqual([]);
  });

  it('prunes files that left the index', async () => {
    const reg = seeded();
    const cache = memoryCache();
    await sync(reg, cache);
    const before = (await cache.keys('registry/main/blob/')).length;
    delete reg.files['templates/kitchen/jar.json'];
    delete reg.files['previews/kitchen/jar.png'];
    const lib = await sync(reg, cache);
    expect(lib.getTemplate('kitchen/jar')).toBeUndefined();
    // jar.json goes; the preview shares its bytes with assets/flame.png, so that blob stays.
    expect((await cache.keys('registry/main/blob/')).length).toBe(before - 1);
  });

  it('merges sources in priority order: the first source wins an id; categories merge', async () => {
    const a = new FakeRegistry('https://a.test/').put('templates/kitchen/jar.json', template('kitchen/jar', { name: 'from A' }));
    const b = new FakeRegistry('https://b.test/')
      .put('templates/kitchen/jar.json', template('kitchen/jar', { name: 'from B' }))
      .put('templates/kitchen/only-b.json', template('kitchen/only-b'));
    b.categories = [{ id: 'kitchen', name: 'B kitchen' }, { id: 'garden', name: 'Garden', order: 2 }];
    const lib = await syncRegistry([src(a, 'a'), src(b, 'b')], { cache: memoryCache(), fetch: router(a, b) });
    expect(lib.getTemplate('kitchen/jar')?.name).toBe('from A');
    expect(lib.entries.filter((e) => e.entry.id === 'kitchen/jar').map((e) => e.source)).toEqual(['a']);
    expect(lib.entries.find((e) => e.entry.id === 'kitchen/only-b')?.source).toBe('b');
    expect(lib.categories.map((c) => c.name)).toEqual(['Kitchen', 'Garden']);
  });

  it('an aborted sync throws and leaves the previous state in place', async () => {
    const reg = seeded();
    const cache = memoryCache();
    await sync(reg, cache);
    reg.put('templates/kitchen/jar.json', template('kitchen/jar', { name: 'changed' }));
    const ctl = new AbortController();
    const fetchThenAbort = (async (input: string | URL | Request, init?: RequestInit) => {
      if (!String(input).endsWith('index.json')) ctl.abort();
      return reg.fetch(input, init);
    }) as typeof fetch;
    await expect(syncRegistry([src(reg)], { cache, fetch: fetchThenAbort, signal: ctl.signal })).rejects.toThrow();
    expect((await loadCachedRegistry([src(reg)], { cache })).getTemplate('kitchen/jar')?.name).toBe('kitchen/jar');
  });
});

describe('preparePublish', () => {
  it('strips filled-in values and fills meta', () => {
    const r = preparePublish(
      template('kitchen/jar', {
        fields: [
          { id: 'item', label: 'Item', type: 'text', default: 'Flour' },
          { id: 'made', label: 'Made', type: 'date', default: 'today' },
          { id: 'size', label: 'Size', type: 'choice', options: ['S', 'L'], default: 'S' },
        ],
        samples: [{ name: 'Full', values: { item: 'Rice' } }],
      }),
      { meta: { author: 'someone' } },
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.samples).toBeUndefined();
    expect(r.value.fields?.map((f) => f.default)).toEqual([undefined, 'today', 'S']);
    expect(r.value.meta).toEqual({ license: 'CC0-1.0', version: '1', author: 'someone' });
  });

  it('allows contact fields and dummy data, warning about likely real personal data', () => {
    const text = (id: string, t: string, x: number) => ({ id, type: 'text', x, y: 0, w: 100, h: 40, text: t });
    const r = preparePublish(
      template('kitchen/jar', {
        fields: [{ id: 'ownerEmail', label: 'Owner', type: 'text' }, { id: 'ip', label: 'IP address', type: 'text' }],
        elements: [text('a', 'jane@example.com · 555-0123', 0), text('b', 'call 212-555-7788', 100), text('c', 'me@company.co', 200)],
      }),
      { meta: { author: 'someone' } },
    );
    expect(r.ok).toBe(true);
    expect(r.issues.filter((i) => i.severity === 'warning').map((i) => i.path)).toEqual(['fields[0]', 'elements[1].text', 'elements[2].text']);
  });

  it('keepValues publishes defaults and samples as they are; personal data still only warns', () => {
    const input = template('events/start', {
      fields: [{ id: 'start', label: 'Start', type: 'date', default: '2026-12-01' }, { id: 'phone', label: 'Phone', type: 'text', default: '212-555-7788' }],
      samples: [{ name: 'Full', values: { start: '2026-12-01' } }],
    });
    const r = preparePublish(input, { meta: { author: 'someone' }, keepValues: true });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.fields?.map((f) => f.default)).toEqual(['2026-12-01', '212-555-7788']);
    expect(r.value.samples).toEqual([{ name: 'Full', values: { start: '2026-12-01' } }]);
    expect(r.issues.every((i) => i.severity === 'warning')).toBe(true);
    expect(publishIssues(r.value).filter((i) => i.severity === 'error').map((i) => i.path)).toEqual(['samples', 'fields[0].default', 'fields[1].default']);
  });

  it('registry build rules honour keepValues', async () => {
    const doc = { ...template('events/start', { fields: [{ id: 'start', label: 'Start', type: 'date', default: '2026-12-01' }] }), meta: { author: 'someone', version: '1', license: 'CC0-1.0' } };
    const bytes = enc(doc);
    const entry = { kind: 'template', id: 'events/start', path: 'templates/events/start.json', schema: 'p1l-template/1', sha256: await sha256Hex(bytes), bytes: bytes.length } as RegistryEntry;
    expect(checkRegistryFile(entry, bytes, { publish: true }).ok).toBe(false);
    expect(checkRegistryFile(entry, bytes, { publish: true, keepValues: true }).ok).toBe(true);
  });
});
