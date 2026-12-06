import type { Template } from '@p1l/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryStore } from './kv';
import { BLANK_MARGIN_DOTS, blankTemplate, createLabelStore, isSavedId, SAVED_PREFIX, type LabelStore } from './store';
import type { LabelExport, PrintRecord, SavedLabel } from './types';

const PANTRY: Template = {
  schema: 'p1l-template/1',
  id: 'kitchen/pantry-jar',
  name: 'Pantry Jar',
  category: 'kitchen',
  media: { size: '30x50' },
  fields: [
    { id: 'contents', type: 'text', label: 'Contents' },
    { id: 'opened', type: 'date', label: 'Opened' },
  ],
  elements: [{ id: 'contents', type: 'text', x: 12, y: 12, w: 360, h: 80, text: '{contents}' }],
};

const bundledLookup = (id: string): Template | undefined => (id === PANTRY.id ? PANTRY : undefined);

let labelsKv: ReturnType<typeof memoryStore<SavedLabel>>;
let printsKv: ReturnType<typeof memoryStore<PrintRecord>>;
let notify: ReturnType<typeof vi.fn<(label: SavedLabel, undo: () => void) => void>>;
let store: LabelStore;

beforeEach(async () => {
  labelsKv = memoryStore<SavedLabel>();
  printsKv = memoryStore<PrintRecord>();
  notify = vi.fn<(label: SavedLabel, undo: () => void) => void>();
  store = createLabelStore(labelsKv, printsKv, bundledLookup, notify);
  await store.ready;
});

/** Let a fire-and-forget write (`void write(...)`) settle. */
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('duplicateTemplate', () => {
  it('copies a bundled template to a new my/ id that the template carries too', async () => {
    const id = await store.duplicateTemplate(PANTRY.id);
    expect(id.startsWith(SAVED_PREFIX)).toBe(true);
    expect(isSavedId(id)).toBe(true);
    const label = await store.getLabel(id);
    expect(label).toBeDefined();
    expect(label?.template.id).toBe(id);
    expect(label?.template.name).toBe('Pantry Jar');
    expect(label?.sourceTemplateId).toBe(PANTRY.id);
    expect(label?.favorite).toBe(false);
    expect(await labelsKv.get(id)).toEqual(label);
    // a deep copy: editing the copy never touches the bundled document
    expect(label?.template.elements).not.toBe(PANTRY.elements);
    expect(label?.template.elements).toEqual(PANTRY.elements);
  });

  it('names a copy of a saved label "… copy" and keeps the original source', async () => {
    const first = await store.duplicateTemplate(PANTRY.id);
    const second = await store.duplicateTemplate(first);
    const label = await store.getLabel(second);
    expect(second).not.toBe(first);
    expect(label?.template.name).toBe('Pantry Jar copy');
    expect(label?.sourceTemplateId).toBe(PANTRY.id);
  });

  it('takes a custom name and rejects unknown ids', async () => {
    const id = await store.duplicateTemplate(PANTRY.id, { name: 'Rice jar' });
    expect((await store.getLabel(id))?.template.name).toBe('Rice jar');
    await expect(store.duplicateTemplate('nope/missing')).rejects.toThrow('Unknown template nope/missing');
  });
});

describe('saveTemplate', () => {
  it('keeps the label metadata, forces the id and bumps updatedAt', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000);
    const id = await store.duplicateTemplate(PANTRY.id);
    await store.setFavorite(id, true);
    await store.recordPrint(id, { contents: 'Rice' });
    now.mockReturnValue(5_000);
    const saved = await store.saveTemplate(id, { ...PANTRY, id: 'something/else', name: 'Renamed' });
    now.mockRestore();
    expect(saved).toMatchObject({
      id,
      createdAt: 1_000,
      updatedAt: 5_000,
      favorite: true,
      sourceTemplateId: PANTRY.id,
      lastValues: { contents: 'Rice' },
    });
    expect(saved.template.id).toBe(id);
    expect(saved.template.name).toBe('Renamed');
    expect(await labelsKv.get(id)).toEqual(saved);
  });

  it('creates the label when the id is new', async () => {
    const saved = await store.saveTemplate('my/fresh', { ...PANTRY, name: 'Fresh' });
    expect(saved.id).toBe('my/fresh');
    expect(saved.template.id).toBe('my/fresh');
    expect(store.snapshot().map((l) => l.id)).toEqual(['my/fresh']);
  });
});

describe('deleteLabel', () => {
  it('removes the label, notifies, and the undo puts it back', async () => {
    const id = await store.duplicateTemplate(PANTRY.id);
    const before = await store.getLabel(id);
    await store.deleteLabel(id);
    expect(await store.getLabel(id)).toBeUndefined();
    expect(await labelsKv.get(id)).toBeUndefined();
    expect(notify).toHaveBeenCalledTimes(1);
    const [label, undo] = notify.mock.calls[0]!;
    expect(label).toEqual(before);
    undo();
    await flush();
    expect(await store.getLabel(id)).toEqual(before);
    expect(await labelsKv.get(id)).toEqual(before);
  });

  it('skips the notification with undo: false and ignores unknown ids', async () => {
    const id = await store.duplicateTemplate(PANTRY.id);
    await store.deleteLabel(id, { undo: false });
    await store.deleteLabel('my/never-existed');
    expect(notify).not.toHaveBeenCalled();
    expect(store.snapshot()).toEqual([]);
  });
});

describe('favorites and print history', () => {
  it('stores a favorite of a bundled template in the print records', async () => {
    await store.setFavorite(PANTRY.id, true);
    expect(store.isFavorite(PANTRY.id)).toBe(true);
    expect(store.snapshot()).toEqual([]);
    expect(await printsKv.get(PANTRY.id)).toEqual({ id: PANTRY.id, lastPrintedAt: 0, lastValues: {}, favorite: true });
    await store.setFavorite(PANTRY.id, false);
    expect(store.isFavorite(PANTRY.id)).toBe(false);
  });

  it('stores a favorite of a saved label on the label', async () => {
    const id = await store.duplicateTemplate(PANTRY.id);
    await store.setFavorite(id, true);
    expect((await store.getLabel(id))?.favorite).toBe(true);
    expect(store.prints().has(id)).toBe(false);
  });

  it('records prints, keeps the favorite flag, and returns rolled last values', async () => {
    await store.setFavorite(PANTRY.id, true);
    await store.recordPrint(PANTRY.id, { contents: 'Oats', opened: '2026-12-01', gone: 'x' });
    const rec = store.prints().get(PANTRY.id);
    expect(rec).toMatchObject({ id: PANTRY.id, favorite: true, lastValues: { contents: 'Oats', opened: '2026-12-01', gone: 'x' } });
    expect(rec?.lastPrintedAt).toBeGreaterThan(0);
    expect(store.lastValues(PANTRY.id, new Date(2026, 11, 5))).toEqual({ contents: 'Oats', opened: '2026-12-05' });
    expect(store.lastValues('kitchen/never-printed')).toBeUndefined();
  });

  it('records prints of a saved label on the label as well', async () => {
    const id = await store.duplicateTemplate(PANTRY.id);
    await store.recordPrint(id, { contents: 'Flour' });
    expect((await labelsKv.get(id))?.lastValues).toEqual({ contents: 'Flour' });
    expect(store.lastValues(id)).toEqual({ contents: 'Flour' });
  });

  it('loads saved labels and print records that are already persisted', async () => {
    const id = await store.duplicateTemplate(PANTRY.id);
    await store.recordPrint(PANTRY.id, { contents: 'Tea' });
    const reopened = createLabelStore(labelsKv, printsKv, bundledLookup, notify);
    expect(reopened.snapshot()).toEqual([]);
    await reopened.ready;
    expect(reopened.snapshot().map((l) => l.id)).toEqual([id]);
    expect(reopened.prints().get(PANTRY.id)?.lastValues).toEqual({ contents: 'Tea' });
  });
});

describe('importLabels', () => {
  const saved = (id: string, extra: Partial<SavedLabel> = {}): SavedLabel => ({
    id,
    template: { ...PANTRY, id, name: `Label ${id}` },
    createdAt: 100,
    updatedAt: 200,
    favorite: true,
    lastValues: { contents: 'Beans' },
    sourceTemplateId: PANTRY.id,
    ...extra,
  });

  it('imports a single SavedLabel under a new id and keeps its metadata', async () => {
    expect(await store.importLabels(saved('my/abc', { collection: 'agent' }))).toBe(1);
    const [label] = store.snapshot();
    expect(label?.id).not.toBe('my/abc');
    expect(isSavedId(label?.id ?? '')).toBe(true);
    expect(label?.template.id).toBe(label?.id);
    expect(label).toMatchObject({
      createdAt: 100,
      favorite: true,
      lastValues: { contents: 'Beans' },
      sourceTemplateId: PANTRY.id,
      collection: 'agent',
    });
  });

  it('imports an export bundle, always as new labels, even over existing ids', async () => {
    const existing = await store.duplicateTemplate(PANTRY.id);
    const bundle: LabelExport = {
      schema: 'p1l-labels/1',
      exportedAt: '2026-12-01T10:00:00.000Z',
      labels: [saved(existing), saved('my/two', { collection: 'agent' })],
    };
    expect(await store.importLabels(bundle)).toBe(2);
    const ids = store.snapshot().map((l) => l.id);
    expect(ids).toHaveLength(3);
    expect(new Set(ids).size).toBe(3);
    expect(ids.filter((i) => i === 'my/two')).toEqual([]);
    expect((await store.getLabel(existing))?.template.name).toBe('Pantry Jar');
    expect(store.snapshot().filter((l) => l.collection === 'agent')).toHaveLength(1);
  });

  it('imports a bare template', async () => {
    expect(await store.importLabels({ ...PANTRY, name: 'From a file' })).toBe(1);
    const [label] = store.snapshot();
    expect(label?.template.name).toBe('From a file');
    expect(label?.template.id).toBe(label?.id);
    expect(label?.favorite).toBe(false);
    expect(label?.sourceTemplateId).toBeUndefined();
  });

  it('ignores data that holds no templates', async () => {
    expect(await store.importLabels({ schema: 'p1l-labels/1', labels: [{ template: { schema: 'other' } }, 42] })).toBe(0);
    expect(await store.importLabels('not json')).toBe(0);
    expect(await store.importLabels(null)).toBe(0);
    expect(store.snapshot()).toEqual([]);
  });
});

describe('exportLabels', () => {
  it('exports all labels, or the chosen ones, in the p1l-labels/1 format', async () => {
    const a = await store.duplicateTemplate(PANTRY.id, { name: 'A' });
    const b = await store.duplicateTemplate(PANTRY.id, { name: 'B' });
    const all = store.exportLabels();
    expect(all.schema).toBe('p1l-labels/1');
    expect(Number.isNaN(Date.parse(all.exportedAt))).toBe(false);
    expect(all.labels.map((l) => l.id).sort()).toEqual([a, b].sort());
    expect(store.exportLabels([b, 'my/missing']).labels.map((l) => l.id)).toEqual([b]);
  });

  it('round-trips through importLabels', async () => {
    await store.duplicateTemplate(PANTRY.id, { name: 'Round trip' });
    const json = JSON.parse(JSON.stringify(store.exportLabels())) as unknown;
    const other = createLabelStore(memoryStore(), memoryStore(), bundledLookup, notify);
    expect(await other.importLabels(json)).toBe(1);
    expect(other.snapshot()[0]?.template.name).toBe('Round trip');
  });
});

describe('subscribe', () => {
  it('notifies with the changed id, null for bulk changes, and stops after unsubscribe', async () => {
    const cb = vi.fn<(id: string | null) => void>();
    const off = store.subscribe(cb);
    const id = await store.duplicateTemplate(PANTRY.id);
    expect(cb).toHaveBeenLastCalledWith(id);
    await store.setFavorite(PANTRY.id, true);
    expect(cb).toHaveBeenLastCalledWith(PANTRY.id);
    await store.importLabels({ ...PANTRY });
    expect(cb).toHaveBeenLastCalledWith(null);
    await store.deleteLabel(id, { undo: false });
    expect(cb).toHaveBeenLastCalledWith(id);
    const calls = cb.mock.calls.length;
    off();
    await store.recordPrint(PANTRY.id, {});
    expect(cb).toHaveBeenCalledTimes(calls);
  });

  it('gives a new snapshot identity on change and the same one otherwise', async () => {
    const s0 = store.snapshot();
    expect(store.snapshot()).toBe(s0);
    await store.duplicateTemplate(PANTRY.id);
    const s1 = store.snapshot();
    expect(s1).not.toBe(s0);
    expect(store.snapshot()).toBe(s1);
  });

  it('sorts the snapshot by updatedAt, newest first', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000);
    const older = await store.duplicateTemplate(PANTRY.id, { name: 'Older' });
    now.mockReturnValue(2_000);
    const newer = await store.duplicateTemplate(PANTRY.id, { name: 'Newer' });
    now.mockReturnValue(3_000);
    expect(store.snapshot().map((l) => l.id)).toEqual([newer, older]);
    await store.saveTemplate(older, { ...PANTRY, name: 'Older, edited' });
    now.mockRestore();
    expect(store.snapshot().map((l) => l.id)).toEqual([older, newer]);
  });
});

describe('blankTemplate', () => {
  it('gives new blank labels the 1.5 mm house inset and keeps the size', () => {
    expect(blankTemplate('my/x', '50x80', 'Blank').media).toEqual({ size: '50x80', margin: BLANK_MARGIN_DOTS });
    expect(blankTemplate('my/y', { widthMm: 40, lengthMm: 60 }, 'Blank').media).toEqual({ widthMm: 40, lengthMm: 60, margin: 12 });
  });
});
