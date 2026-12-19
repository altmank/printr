/**
 * Presets: named sets of field values for one template ("BPC + TB blend", "Kitchen freezer"). Keyed by template id,
 * so they work for bundled, saved and registry templates alike. Persisted in IndexedDB (`presets`) beside the label
 * store; reads are synchronous from memory after `ready`.
 */
import type { FieldValues } from '@p1l/core';
import { kvStore, type KvStore } from './kv';

export interface Preset {
  readonly id: string;
  readonly templateId: string;
  readonly name: string;
  readonly values: FieldValues;
  /** Pinned to Home for one-tap printing. */
  readonly favorite?: boolean;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface PresetStore {
  readonly ready: Promise<void>;
  /** Every preset, oldest first. Stable identity between changes. */
  all(): readonly Preset[];
  get(id: string): Preset | undefined;
  /** A template's presets in the order they were made. */
  forTemplate(templateId: string): readonly Preset[];
  /** Saves values under a name. A preset of the same template with the same name (any case) is updated instead. */
  save(templateId: string, name: string, values: FieldValues): Promise<Preset>;
  rename(id: string, name: string): Promise<void>;
  /** Replaces a preset's values (e.g. with the form's current ones). */
  update(id: string, values: FieldValues): Promise<void>;
  setFavorite(id: string, on: boolean): Promise<void>;
  /** Deletes a preset; resolves with it so the caller can offer Undo via `restore`. */
  remove(id: string): Promise<Preset | undefined>;
  restore(preset: Preset): Promise<void>;
  /** Adds presets from a backup; `templateId` maps old ids to new ones (imported labels get new ids). Never overwrites. */
  importPresets(list: unknown, mapTemplateId?: (id: string) => string | undefined): Promise<number>;
  subscribe(cb: () => void): () => void;
}

export const PRESET_NAME_MAX = 60;

export function cleanPresetName(name: string): string {
  return name.replace(/\s+/g, ' ').trim().slice(0, PRESET_NAME_MAX);
}

function newPresetId(t: number): string {
  return `p/${t.toString(36)}${Math.floor(Math.random() * 36 ** 6).toString(36).padStart(6, '0')}`;
}

export function isPreset(v: unknown): v is Preset {
  if (typeof v !== 'object' || v === null) return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.id === 'string' && typeof o.templateId === 'string' && typeof o.name === 'string' &&
    typeof o.values === 'object' && o.values !== null && !Array.isArray(o.values)
  );
}

/** Only string, number and boolean values survive (what fields hold). */
function cleanValues(v: object): FieldValues {
  const out: Record<string, string | number | boolean> = {};
  for (const [k, x] of Object.entries(v)) if (typeof x === 'string' || typeof x === 'number' || typeof x === 'boolean') out[k] = x;
  return out;
}

export function createPresetStore(kv: KvStore<Preset> = kvStore<Preset>('presets'), now: () => number = Date.now): PresetStore {
  const presets = new Map<string, Preset>();
  const listeners = new Set<() => void>();
  let view: readonly Preset[] = [];
  let byTemplate = new Map<string, readonly Preset[]>();

  const emit = () => {
    view = [...presets.values()].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
    const m = new Map<string, Preset[]>();
    for (const p of view) m.set(p.templateId, [...(m.get(p.templateId) ?? []), p]);
    byTemplate = m;
    for (const l of listeners) l();
  };

  const ready = kv.getAll().then(
    (list) => {
      for (const p of list) if (isPreset(p)) presets.set(p.id, p);
      emit();
    },
    (err: unknown) => console.error('[presets] could not open the presets', err),
  );

  const write = async (p: Preset) => {
    presets.set(p.id, p);
    emit();
    await kv.put(p.id, p);
    return p;
  };

  const store: PresetStore = {
    ready,
    all: () => view,
    get: (id) => presets.get(id),
    forTemplate: (templateId) => byTemplate.get(templateId) ?? [],
    async save(templateId, name, values) {
      await ready;
      const clean = cleanPresetName(name);
      if (!clean) throw new Error('A preset needs a name');
      const t = now();
      const same = store.forTemplate(templateId).find((p) => p.name.toLowerCase() === clean.toLowerCase());
      if (same) return write({ ...same, name: clean, values: cleanValues(values), updatedAt: t });
      return write({ id: newPresetId(t), templateId, name: clean, values: cleanValues(values), createdAt: t, updatedAt: t });
    },
    async rename(id, name) {
      await ready;
      const cur = presets.get(id);
      const clean = cleanPresetName(name);
      if (!cur || !clean || clean === cur.name) return;
      await write({ ...cur, name: clean, updatedAt: now() });
    },
    async update(id, values) {
      await ready;
      const cur = presets.get(id);
      if (cur) await write({ ...cur, values: cleanValues(values), updatedAt: now() });
    },
    async setFavorite(id, on) {
      await ready;
      const cur = presets.get(id);
      if (!cur || !!cur.favorite === on) return;
      const { favorite: _f, ...rest } = cur;
      await write(on ? { ...rest, favorite: true } : rest);
    },
    async remove(id) {
      await ready;
      const cur = presets.get(id);
      if (!cur) return undefined;
      presets.delete(id);
      emit();
      await kv.delete(id);
      return cur;
    },
    async restore(preset) {
      await ready;
      await write(preset);
    },
    async importPresets(list, mapTemplateId = (id) => id) {
      await ready;
      if (!Array.isArray(list)) return 0;
      let n = 0;
      for (const item of list) {
        if (!isPreset(item)) continue;
        const templateId = mapTemplateId(item.templateId);
        const name = cleanPresetName(item.name);
        if (!templateId || !name) continue;
        // Never overwrite: a preset with the same name already on that template wins.
        if (store.forTemplate(templateId).some((p) => p.name.toLowerCase() === name.toLowerCase())) continue;
        const t = now();
        const p: Preset = {
          id: newPresetId(t),
          templateId,
          name,
          values: cleanValues(item.values),
          ...(item.favorite ? { favorite: true } : {}),
          createdAt: typeof item.createdAt === 'number' ? item.createdAt : t,
          updatedAt: t,
        };
        presets.set(p.id, p);
        emit();
        await kv.put(p.id, p);
        n++;
      }
      return n;
    },
    subscribe(cb) {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },
  };
  return store;
}
