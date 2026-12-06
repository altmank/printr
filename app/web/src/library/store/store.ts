/**
 * "My labels" store: saved labels in IndexedDB plus print history for every template (bundled or saved).
 * Reads are synchronous from an in-memory snapshot after `ready`; writes persist, then notify subscribers.
 */
import type { FieldValues, MediaSpec, Template } from '@p1l/core';
import { labelDims } from '@/render/media';
import { toast } from '@/ui';
import { getBundledTemplate } from '../catalog';
import { rollValues } from './dates';
import { kvStore, type KvStore } from './kv';
import type { LabelExport, PrintRecord, SavedLabel, StoreListener } from './types';

export interface LabelStore {
  readonly ready: Promise<void>;
  /** Sync snapshot (empty until `ready`). Sorted by updatedAt, newest first. Stable identity between changes. */
  snapshot(): readonly SavedLabel[];
  prints(): ReadonlyMap<string, PrintRecord>;
  listLabels(): Promise<readonly SavedLabel[]>;
  getLabel(id: string): Promise<SavedLabel | undefined>;
  putLabel(doc: SavedLabel): Promise<SavedLabel>;
  saveTemplate(id: string, template: Template): Promise<SavedLabel>;
  deleteLabel(id: string, opts?: { undo?: boolean }): Promise<void>;
  duplicateTemplate(templateId: string, opts?: { name?: string }): Promise<string>;
  /** `size`: a preset key ('30x50') or a custom spec ({ widthMm, lengthMm }). */
  createBlank(size: string | MediaSpec): Promise<string>;
  setFavorite(id: string, on: boolean): Promise<void>;
  recordPrint(id: string, values: FieldValues): Promise<void>;
  lastValues(id: string, now?: Date): FieldValues | undefined;
  resolveTemplate(id: string): Template | undefined;
  isFavorite(id: string): boolean;
  importLabels(data: unknown): Promise<number>;
  exportLabels(ids?: readonly string[]): LabelExport;
  subscribe(cb: StoreListener): () => void;
}

export const SAVED_PREFIX = 'my/';

export function newLabelId(): string {
  const rand = Math.floor(Math.random() * 36 ** 6).toString(36).padStart(6, '0');
  return `${SAVED_PREFIX}${Date.now().toString(36)}${rand}`;
}

export function isSavedId(id: string): boolean {
  return id.startsWith(SAVED_PREFIX);
}

/** Safe-area inset for new blank labels, in dots: the 1.5 mm house inset. */
export const BLANK_MARGIN_DOTS = 12;

export function blankTemplate(id: string, size: string | MediaSpec, name: string): Template {
  const media = { ...(typeof size === 'string' ? { size } : size), margin: BLANK_MARGIN_DOTS };
  return { schema: 'p1l-template/1', id, name, media, fields: [], elements: [] };
}

function isSavedLabel(v: unknown): v is SavedLabel {
  if (typeof v !== 'object' || v === null) return false;
  const o = v as Record<string, unknown>;
  const t = o.template as Record<string, unknown> | undefined;
  return typeof o.id === 'string' && typeof t === 'object' && t !== null && t.schema === 'p1l-template/1';
}

export function createLabelStore(
  labelsKv: KvStore<SavedLabel> = kvStore<SavedLabel>('labels'),
  printsKv: KvStore<PrintRecord> = kvStore<PrintRecord>('prints'),
  bundled: (id: string) => Template | undefined = getBundledTemplate,
  notifyDelete: (label: SavedLabel, undo: () => void) => void = (label, undo) =>
    toast(`Deleted “${label.template.name}”`, { action: { label: 'Undo', onClick: undo } }),
): LabelStore {
  const labels = new Map<string, SavedLabel>();
  const prints = new Map<string, PrintRecord>();
  const listeners = new Set<StoreListener>();
  let sorted: readonly SavedLabel[] = [];
  let printsView: ReadonlyMap<string, PrintRecord> = new Map();

  const emit = (id: string | null) => {
    sorted = [...labels.values()].sort((a, b) => b.updatedAt - a.updatedAt);
    printsView = new Map(prints);
    for (const l of listeners) l(id);
  };

  const ready = Promise.all([labelsKv.getAll(), printsKv.getAll()]).then(
    ([ls, ps]) => {
      for (const l of ls) if (isSavedLabel(l)) labels.set(l.id, l);
      for (const p of ps) prints.set(p.id, p);
      emit(null);
    },
    (err: unknown) => console.error('[library] could not open the label store', err),
  );

  const write = async (label: SavedLabel): Promise<SavedLabel> => {
    labels.set(label.id, label);
    emit(label.id);
    await labelsKv.put(label.id, label);
    return label;
  };

  const resolveTemplate = (id: string) => labels.get(id)?.template ?? bundled(id);

  const create = (template: Template, sourceTemplateId?: string): Promise<SavedLabel> => {
    const now = Date.now();
    return write({ id: template.id, template, createdAt: now, updatedAt: now, favorite: false, ...(sourceTemplateId ? { sourceTemplateId } : {}) });
  };

  const store: LabelStore = {
    ready,
    snapshot: () => sorted,
    prints: () => printsView,
    async listLabels() {
      await ready;
      return sorted;
    },
    async getLabel(id) {
      await ready;
      return labels.get(id);
    },
    async putLabel(doc) {
      await ready;
      const template = doc.template.id === doc.id ? doc.template : { ...doc.template, id: doc.id };
      return write({ ...doc, template, updatedAt: Date.now() });
    },
    async saveTemplate(id, template) {
      await ready;
      const cur = labels.get(id);
      if (!cur) return create({ ...template, id });
      return write({ ...cur, template: { ...template, id }, updatedAt: Date.now() });
    },
    async deleteLabel(id, opts) {
      await ready;
      const cur = labels.get(id);
      if (!cur) return;
      labels.delete(id);
      emit(id);
      await labelsKv.delete(id);
      if (opts?.undo !== false) notifyDelete(cur, () => void write(cur));
    },
    async duplicateTemplate(templateId, opts) {
      await ready;
      const src = resolveTemplate(templateId);
      if (!src) throw new Error(`Unknown template ${templateId}`);
      const id = newLabelId();
      const fromSaved = labels.get(templateId);
      const name = opts?.name ?? (fromSaved ? `${src.name} copy` : src.name);
      const source = fromSaved ? fromSaved.sourceTemplateId : templateId;
      await create({ ...structuredClone(src), id, name }, source);
      return id;
    },
    async createBlank(size) {
      await ready;
      const id = newLabelId();
      await create(blankTemplate(id, size, `Untitled ${labelDims(size).label}`));
      return id;
    },
    async setFavorite(id, on) {
      await ready;
      const cur = labels.get(id);
      if (cur) {
        await write({ ...cur, favorite: on });
        return;
      }
      const p = prints.get(id);
      const rec: PrintRecord = { id, lastPrintedAt: p?.lastPrintedAt ?? 0, lastValues: p?.lastValues ?? {}, favorite: on };
      prints.set(id, rec);
      emit(id);
      await printsKv.put(id, rec);
    },
    async recordPrint(id, values) {
      await ready;
      const now = Date.now();
      const cur = labels.get(id);
      if (cur) {
        labels.set(id, { ...cur, lastPrintedAt: now, lastValues: { ...values } });
        await labelsKv.put(id, labels.get(id) as SavedLabel);
      }
      const rec: PrintRecord = { id, lastPrintedAt: now, lastValues: { ...values }, ...(prints.get(id)?.favorite ? { favorite: true } : {}) };
      prints.set(id, rec);
      emit(id);
      await printsKv.put(id, rec);
    },
    lastValues(id, now) {
      const last = labels.get(id)?.lastValues ?? prints.get(id)?.lastValues;
      if (!last) return undefined;
      return rollValues(resolveTemplate(id)?.fields, last, now);
    },
    resolveTemplate,
    isFavorite: (id) => labels.get(id)?.favorite ?? prints.get(id)?.favorite ?? false,
    async importLabels(data) {
      await ready;
      const list: unknown[] = isSavedLabel(data)
        ? [data]
        : typeof data === 'object' && data !== null && 'labels' in data && Array.isArray(data.labels)
          ? data.labels
          : typeof data === 'object' && data !== null && 'schema' in data && data.schema === 'p1l-template/1'
            ? [{ template: data }]
            : [];
      let n = 0;
      const now = Date.now();
      for (const item of list) {
        const t = (item as { template?: unknown }).template;
        if (typeof t !== 'object' || t === null || (t as { schema?: unknown }).schema !== 'p1l-template/1') continue;
        const id = newLabelId(); // never overwrite: imports always land as new labels
        const prev = isSavedLabel(item) ? item : undefined;
        const label: SavedLabel = {
          id,
          template: { ...(t as Template), id },
          createdAt: prev?.createdAt ?? now,
          updatedAt: now,
          favorite: prev?.favorite ?? false,
          ...(prev?.lastValues ? { lastValues: prev.lastValues } : {}),
          ...(prev?.sourceTemplateId ? { sourceTemplateId: prev.sourceTemplateId } : {}),
          ...(prev?.collection ? { collection: prev.collection } : {}),
        };
        labels.set(id, label);
        await labelsKv.put(id, label);
        n++;
      }
      if (n) emit(null);
      return n;
    },
    exportLabels(ids) {
      const pick = ids ? ids.map((id) => labels.get(id)).filter((l): l is SavedLabel => !!l) : sorted;
      return { schema: 'p1l-labels/1', exportedAt: new Date().toISOString(), labels: pick };
    },
    subscribe(cb) {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },
  };
  return store;
}
