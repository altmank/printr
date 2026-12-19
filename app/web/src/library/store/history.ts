/**
 * Print history: one entry per successful print (quick print, the designer's Print, agent prints), newest first.
 * Each entry keeps a snapshot of the template as printed, so a reprint matches the paper even after the label changes.
 *
 * Persisted in IndexedDB beside the label store: `history` holds entries keyed by id (with a `templateKey` instead
 * of the template), `historyTemplates` holds the snapshots keyed by content, so reprinting one label 500 times stores
 * its template (and any embedded image) once. Reads are synchronous from memory after `ready`.
 */
import type { FieldValues, MediaSpec, Template } from '@p1l/core';
import { fnv1a } from '@/render/cache';
import { kvStore, type KvStore } from './kv';

/** Default number of entries kept; the oldest drop off. */
export const HISTORY_CAP = 500;

/** The stock a print went on when it wasn't the template's own size. */
export interface HistoryStock {
  /** Quick print's stock option value (`size:50x80`, `roll:<id>`), to pick the same roll on a reprint. */
  readonly key: string;
  /** Shown on the row, e.g. "Shelf · 40 × 30 mm". */
  readonly label: string;
  readonly media: MediaSpec;
}

export interface HistoryEntry {
  readonly id: string;
  readonly printedAt: number;
  /** The library id it was printed from (saved label or template); absent for agent prints of an ad-hoc template. */
  readonly labelId?: string;
  readonly name: string;
  /** The template as printed (counter steps applied). */
  readonly template: Template;
  /** Field values as printed (counters at their first value). */
  readonly values: FieldValues;
  /** Labels printed. */
  readonly copies: number;
  readonly stock?: HistoryStock;
  /** Who printed it. */
  readonly via: 'app' | 'agent';
}

export type HistoryInput = Omit<HistoryEntry, 'id' | 'printedAt' | 'via'> & { readonly via?: HistoryEntry['via'] };

/** What IndexedDB holds per entry: the template by content key. */
export type StoredHistoryEntry = Omit<HistoryEntry, 'template'> & { readonly templateKey: string };
/** A template snapshot in `historyTemplates`, stored under (and carrying) its content key. */
export interface StoredSnapshot {
  readonly key: string;
  readonly template: Template;
}

export interface PrintStats {
  /** Prints recorded for the label (jobs, not labels). */
  readonly count: number;
  readonly lastAt: number;
}

export interface PrintHistory {
  readonly ready: Promise<void>;
  /** Newest first. Stable identity between changes. */
  entries(): readonly HistoryEntry[];
  get(id: string): HistoryEntry | undefined;
  /** Appends an entry (when history is on). Resolves with it, or null when history is off. */
  record(input: HistoryInput): Promise<HistoryEntry | null>;
  remove(id: string): Promise<void>;
  clear(): Promise<void>;
  /** How often a label was printed, per the kept history. */
  statsFor(labelId: string): PrintStats | undefined;
  subscribe(cb: () => void): () => void;
}

export interface PrintHistoryOptions {
  entriesKv?: KvStore<StoredHistoryEntry>;
  templatesKv?: KvStore<StoredSnapshot>;
  /** Whether prints are recorded (Settings › Keep print history). */
  enabled?: () => boolean;
  cap?: number;
  now?: () => number;
}

function newEntryId(t: number): string {
  return `h/${t.toString(36)}${Math.floor(Math.random() * 36 ** 6).toString(36).padStart(6, '0')}`;
}

function isStoredEntry(v: unknown): v is StoredHistoryEntry {
  if (typeof v !== 'object' || v === null) return false;
  const o = v as Record<string, unknown>;
  return typeof o.id === 'string' && typeof o.printedAt === 'number' && typeof o.templateKey === 'string' && typeof o.name === 'string';
}

export function createPrintHistory({
  entriesKv = kvStore<StoredHistoryEntry>('history'),
  templatesKv = kvStore<StoredSnapshot>('historyTemplates'),
  enabled = () => true,
  cap = HISTORY_CAP,
  now = Date.now,
}: PrintHistoryOptions = {}): PrintHistory {
  /** Oldest first (appends are cheap; the view reverses). */
  let list: { entry: HistoryEntry; templateKey: string }[] = [];
  const templates = new Map<string, Template>();
  const json = new Map<string, string>();
  const listeners = new Set<() => void>();
  let view: readonly HistoryEntry[] = [];
  let stats = new Map<string, PrintStats>();

  const emit = () => {
    view = list.map((x) => x.entry).reverse();
    stats = new Map();
    for (const { entry } of list) {
      if (!entry.labelId) continue;
      const cur = stats.get(entry.labelId);
      stats.set(entry.labelId, { count: (cur?.count ?? 0) + 1, lastAt: Math.max(cur?.lastAt ?? 0, entry.printedAt) });
    }
    for (const l of listeners) l();
  };

  /** Drop snapshots no entry uses any more. */
  const collect = async (keys: Iterable<string>) => {
    const used = new Set(list.map((x) => x.templateKey));
    for (const k of keys) {
      if (used.has(k) || !templates.has(k)) continue;
      templates.delete(k);
      json.delete(k);
      await templatesKv.delete(k);
    }
  };

  const ready = Promise.all([entriesKv.getAll(), loadTemplates()]).then(
    async ([stored]) => {
      const broken: string[] = [];
      for (const s of stored) {
        if (!isStoredEntry(s)) continue;
        const template = templates.get(s.templateKey);
        if (!template) {
          broken.push(s.id);
          continue;
        }
        const { templateKey, ...rest } = s;
        list.push({ entry: { ...rest, template }, templateKey });
      }
      list.sort((a, b) => a.entry.printedAt - b.entry.printedAt);
      emit();
      for (const id of broken) await entriesKv.delete(id);
      await collect([...templates.keys()]);
    },
    (err: unknown) => console.error('[history] could not open the print history', err),
  );

  async function loadTemplates() {
    for (const snap of await templatesKv.getAll()) {
      if (typeof snap?.key !== 'string' || typeof snap.template !== 'object') continue;
      templates.set(snap.key, snap.template);
      json.set(snap.key, JSON.stringify(snap.template));
    }
  }

  /** Content key; on the (unlikely) hash clash with a different template, a suffix keeps them apart. */
  function keyFor(s: string): string {
    const base = `${fnv1a(s)}-${s.length.toString(36)}`;
    let key = base;
    for (let i = 1; json.has(key) && json.get(key) !== s; i++) key = `${base}-${i}`;
    return key;
  }

  const history: PrintHistory = {
    ready,
    entries: () => view,
    get: (id) => list.find((x) => x.entry.id === id)?.entry,
    async record(input) {
      await ready;
      if (!enabled()) return null;
      const t = now();
      const s = JSON.stringify(input.template);
      const templateKey = keyFor(s);
      let template = templates.get(templateKey);
      if (!template) {
        template = structuredClone(input.template);
        templates.set(templateKey, template);
        json.set(templateKey, s);
        await templatesKv.put(templateKey, { key: templateKey, template });
      }
      const entry: HistoryEntry = {
        id: newEntryId(t),
        printedAt: t,
        ...(input.labelId ? { labelId: input.labelId } : {}),
        name: input.name,
        template,
        values: { ...input.values },
        copies: input.copies,
        ...(input.stock ? { stock: input.stock } : {}),
        via: input.via ?? 'app',
      };
      list.push({ entry, templateKey });
      const dropped = list.length > cap ? list.splice(0, list.length - cap) : [];
      emit();
      const { template: _t, ...rest } = entry;
      await entriesKv.put(entry.id, { ...rest, templateKey });
      for (const d of dropped) await entriesKv.delete(d.entry.id);
      await collect(dropped.map((d) => d.templateKey));
      return entry;
    },
    async remove(id) {
      await ready;
      const i = list.findIndex((x) => x.entry.id === id);
      if (i < 0) return;
      const [gone] = list.splice(i, 1);
      emit();
      await entriesKv.delete(id);
      if (gone) await collect([gone.templateKey]);
    },
    async clear() {
      await ready;
      list = [];
      templates.clear();
      json.clear();
      emit();
      await entriesKv.clear();
      await templatesKv.clear();
    },
    statsFor: (labelId) => stats.get(labelId),
    subscribe(cb) {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },
  };
  return history;
}
