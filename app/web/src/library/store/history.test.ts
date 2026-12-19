import type { Template } from '@p1l/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { createPrintHistory, type HistoryInput, type PrintHistory, type StoredHistoryEntry, type StoredSnapshot } from './history';
import { memoryStore } from './kv';

const JAR: Template = {
  schema: 'p1l-template/1',
  id: 'kitchen/pantry-jar',
  name: 'Pantry Jar',
  media: { size: '30x50' },
  fields: [{ id: 'contents', type: 'text', label: 'Contents' }],
  elements: [{ id: 'contents', type: 'text', x: 12, y: 12, w: 360, h: 80, text: '{contents}' }],
};

const input = (contents: string, extra: Partial<HistoryInput> = {}): HistoryInput => ({
  labelId: JAR.id,
  name: JAR.name,
  template: JAR,
  values: { contents },
  copies: 1,
  ...extra,
});

let entriesKv: ReturnType<typeof memoryStore<StoredHistoryEntry>>;
let templatesKv: ReturnType<typeof memoryStore<StoredSnapshot>>;
let enabled: boolean;
let clock: number;
let history: PrintHistory;

const open = (cap?: number) =>
  createPrintHistory({ entriesKv, templatesKv, enabled: () => enabled, now: () => ++clock, ...(cap ? { cap } : {}) });

beforeEach(async () => {
  entriesKv = memoryStore<StoredHistoryEntry>();
  templatesKv = memoryStore<StoredSnapshot>();
  enabled = true;
  clock = 1000;
  history = open();
  await history.ready;
});

describe('record', () => {
  it('appends entries newest first with a snapshot, values, copies and stock', async () => {
    await history.record(input('Rice'));
    const stock = { key: 'roll:r1', label: 'Shelf · 40 × 30 mm', media: { widthMm: 40, lengthMm: 30 } };
    const e = await history.record(input('Oats', { copies: 3, stock }));
    expect(history.entries().map((x) => x.values.contents)).toEqual(['Oats', 'Rice']);
    expect(e).toMatchObject({ labelId: JAR.id, name: 'Pantry Jar', copies: 3, stock, via: 'app' });
    expect(e?.id).toMatch(/^h\//);
    expect(e?.template).toEqual(JAR);
    expect(history.get(e!.id)).toBe(e);
  });

  it('keeps the template as printed, even when the caller changes it later', async () => {
    const t = structuredClone(JAR);
    await history.record(input('Rice', { template: t }));
    t.name = 'Renamed';
    expect(history.entries()[0]?.template.name).toBe('Pantry Jar');
  });

  it('stores one snapshot for identical templates', async () => {
    await history.record(input('Rice'));
    await history.record(input('Oats'));
    await history.record(input('Tea', { template: { ...JAR, name: 'Tea Jar' } }));
    expect(await templatesKv.getAll()).toHaveLength(2);
  });

  it('records nothing while history is off', async () => {
    enabled = false;
    expect(await history.record(input('Rice'))).toBeNull();
    expect(history.entries()).toHaveLength(0);
    expect(await entriesKv.getAll()).toHaveLength(0);
  });

  it('drops the oldest entries past the cap, and their unused snapshots', async () => {
    history = open(3);
    await history.ready;
    await history.record(input('A', { template: { ...JAR, name: 'Old' } }));
    for (const c of ['B', 'C', 'D']) await history.record(input(c));
    expect(history.entries().map((x) => x.values.contents)).toEqual(['D', 'C', 'B']);
    expect(await entriesKv.getAll()).toHaveLength(3);
    expect((await templatesKv.getAll()).map((s) => s.template.name)).toEqual(['Pantry Jar']);
  });
});

describe('persistence', () => {
  it('survives a restart in order, with templates restored', async () => {
    await history.record(input('Rice'));
    await history.record(input('Oats', { via: 'agent' }));
    const again = open();
    await again.ready;
    expect(again.entries().map((x) => [x.values.contents, x.via])).toEqual([['Oats', 'agent'], ['Rice', 'app']]);
    expect(again.entries()[0]?.template).toEqual(JAR);
  });

  it('skips entries whose snapshot is missing', async () => {
    await history.record(input('Rice'));
    await templatesKv.clear();
    const again = open();
    await again.ready;
    expect(again.entries()).toHaveLength(0);
    expect(await entriesKv.getAll()).toHaveLength(0);
  });
});

describe('remove and clear', () => {
  it('deletes one entry and its snapshot once unused', async () => {
    const a = await history.record(input('Rice'));
    const b = await history.record(input('Tea', { template: { ...JAR, name: 'Tea Jar' } }));
    await history.remove(b!.id);
    expect(history.entries().map((x) => x.id)).toEqual([a!.id]);
    expect(await entriesKv.getAll()).toHaveLength(1);
    expect(await templatesKv.getAll()).toHaveLength(1);
  });

  it('clears everything', async () => {
    await history.record(input('Rice'));
    await history.record(input('Oats'));
    await history.clear();
    expect(history.entries()).toHaveLength(0);
    expect(await entriesKv.getAll()).toHaveLength(0);
    expect(await templatesKv.getAll()).toHaveLength(0);
  });
});

describe('stats and subscribe', () => {
  it('counts prints per label and tracks the last one', async () => {
    await history.record(input('Rice'));
    const last = await history.record(input('Oats'));
    await history.record(input('x', { labelId: 'my/other' }));
    expect(history.statsFor(JAR.id)).toEqual({ count: 2, lastAt: last!.printedAt });
    expect(history.statsFor('nope')).toBeUndefined();
  });

  it('notifies subscribers on every change', async () => {
    let n = 0;
    const off = history.subscribe(() => n++);
    const e = await history.record(input('Rice'));
    await history.remove(e!.id);
    await history.clear();
    off();
    await history.record(input('Oats'));
    expect(n).toBe(3);
  });
});
