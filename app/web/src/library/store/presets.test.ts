import { beforeEach, describe, expect, it } from 'vitest';
import { memoryStore } from './kv';
import { createPresetStore, type Preset, type PresetStore } from './presets';

let kv: ReturnType<typeof memoryStore<Preset>>;
let clock: number;
let presets: PresetStore;

const open = () => createPresetStore(kv, () => ++clock);

beforeEach(async () => {
  kv = memoryStore<Preset>();
  clock = 1000;
  presets = open();
  await presets.ready;
});

describe('save', () => {
  it('saves named values per template, in the order they were made', async () => {
    const a = await presets.save('kitchen/jar', '  Kitchen   freezer ', { contents: 'Peas', n: 2, on: true });
    await presets.save('kitchen/jar', 'BPC + TB blend', { contents: 'Blend' });
    await presets.save('other', 'Elsewhere', {});
    expect(a).toMatchObject({ templateId: 'kitchen/jar', name: 'Kitchen freezer', values: { contents: 'Peas', n: 2, on: true } });
    expect(presets.forTemplate('kitchen/jar').map((p) => p.name)).toEqual(['Kitchen freezer', 'BPC + TB blend']);
    expect(presets.forTemplate('missing')).toEqual([]);
  });

  it('updates a preset with the same name (any case) instead of adding one', async () => {
    const a = await presets.save('t', 'Freezer', { contents: 'Peas' });
    const b = await presets.save('t', 'freezer', { contents: 'Corn' });
    expect(b.id).toBe(a.id);
    expect(presets.forTemplate('t')).toHaveLength(1);
    expect(presets.get(a.id)?.values).toEqual({ contents: 'Corn' });
  });

  it('needs a name', async () => {
    await expect(presets.save('t', '   ', {})).rejects.toThrow();
  });

  it('persists across a restart', async () => {
    await presets.save('t', 'Freezer', { contents: 'Peas' });
    const again = open();
    await again.ready;
    expect(again.forTemplate('t').map((p) => p.name)).toEqual(['Freezer']);
  });
});

describe('edit', () => {
  it('renames, updates values and stars', async () => {
    const p = await presets.save('t', 'Freezer', { contents: 'Peas' });
    await presets.rename(p.id, 'Chest freezer');
    await presets.update(p.id, { contents: 'Corn' });
    await presets.setFavorite(p.id, true);
    expect(presets.get(p.id)).toMatchObject({ name: 'Chest freezer', values: { contents: 'Corn' }, favorite: true });
    await presets.setFavorite(p.id, false);
    expect(presets.get(p.id)?.favorite).toBeUndefined();
    expect((await kv.get(p.id))?.name).toBe('Chest freezer');
  });

  it('removes and restores', async () => {
    const p = await presets.save('t', 'Freezer', {});
    const gone = await presets.remove(p.id);
    expect(presets.forTemplate('t')).toEqual([]);
    expect(await kv.get(p.id)).toBeUndefined();
    await presets.restore(gone!);
    expect(presets.forTemplate('t').map((x) => x.id)).toEqual([p.id]);
  });
});

describe('importPresets', () => {
  it('adds valid presets under mapped template ids and never overwrites by name', async () => {
    await presets.save('kitchen/jar', 'Freezer', { contents: 'Mine' });
    const n = await presets.importPresets(
      [
        { id: 'p/x', templateId: 'my/old', name: 'Shed', values: { a: 1 }, favorite: true, createdAt: 5, updatedAt: 5 },
        { id: 'p/y', templateId: 'kitchen/jar', name: 'freezer', values: { contents: 'Theirs' }, createdAt: 6, updatedAt: 6 },
        { id: 'p/z', templateId: 'my/gone', name: 'Orphan', values: {}, createdAt: 7, updatedAt: 7 },
        { nonsense: true },
      ],
      (id) => (id === 'my/old' ? 'my/new' : id === 'my/gone' ? undefined : id),
    );
    expect(n).toBe(1);
    expect(presets.forTemplate('my/new')).toMatchObject([{ name: 'Shed', values: { a: 1 }, favorite: true }]);
    expect(presets.forTemplate('kitchen/jar').map((p) => p.values.contents)).toEqual(['Mine']);
  });
});
