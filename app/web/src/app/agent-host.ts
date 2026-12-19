/**
 * AgentHost implementation (contract: `src/agent/host.ts`, owned by p1-agent). Desktop app only.
 * Built from injected dependencies so it is testable without IndexedDB, a printer or a router; `createAppAgentHost()`
 * in `./agent-wiring.ts` supplies the real ones.
 */
import type { Bitmap1, FieldValue, Template } from '@p1l/core';
import type { AgentHost, DocumentDraft, PrintJob } from '@/agent/host';
import { AGENT_COLLECTION, AgentError, ErrorCode, type LabelSummary, type OpenDocument, type RegistryInfo, type Screen } from '@/agent/protocol';
import type { CatalogEntry } from '@/library/catalog-core';
import type { SavedLabel } from '@/library/store/types';
import type { OpenDesignerHandle } from './open-designer';

/** SavedLabel plus the collection tag the library store keeps for agent-made labels. */
type SavedWithCollection = SavedLabel & { readonly collection?: string };

export interface AgentHostDeps {
  readonly app: AgentHost['app'];
  readonly labels: {
    snapshot(): readonly SavedWithCollection[];
    getLabel(id: string): Promise<SavedWithCollection | undefined>;
    putLabel(doc: SavedWithCollection): Promise<unknown>;
    newId(): string;
    subscribe(cb: () => void): () => void;
  };
  readonly bundled: () => readonly CatalogEntry[];
  /** The user's template sources (Settings › Template sources), in priority order. None by default. */
  readonly registries?: () => readonly RegistryInfo[];
  readonly designer: {
    get(): OpenDesignerHandle | null;
    onChange(cb: () => void): () => void;
  };
  readonly router: {
    current(): { screen: Screen; id: string | null };
    go(screen: Screen, id?: string): void;
    onChange(cb: () => void): () => void;
  };
  readonly printer: {
    info(): { connected: boolean; name?: string; battery?: number; busy?: boolean };
    /**
     * Print rendered labels for `template`'s media (the printer applies toHeadBitmap + the user's offset). `job` is the
     * request they came from (for print history).
     */
    print(bitmaps: readonly Bitmap1[], template: Template, job?: PrintJob): Promise<'done' | 'failed' | 'cancelled'>;
    onChange(cb: () => void): () => void;
  };
  /** Render one label per value set (counter fields advance per copy inside the renderer). */
  readonly render: (template: Template, values: Readonly<Record<string, FieldValue>>, copies: number) => Promise<readonly Bitmap1[]>;
  /** Show the print-confirm sheet. Resolves with the user's answer; `allowSession` = "allow for this session". */
  readonly confirmPrint: (job: PrintJob) => Promise<{ ok: boolean; allowSession: boolean }>;
  /** Offer to restore an overwritten label (undo toast). */
  readonly notifyOverwrite: (name: string, restore: () => void) => void;
  /** Quick print's presets (named field values per label id). Without it, savePreset is unsupported. */
  readonly presets?: {
    forTemplate(templateId: string): readonly { readonly name: string }[];
    save(templateId: string, name: string, values: Readonly<Record<string, FieldValue>>): Promise<{ readonly id: string }>;
  };
  readonly now?: () => number;
}

const matches = (s: LabelSummary, q: string | undefined) => {
  if (!q) return true;
  const needle = q.toLowerCase();
  return [s.name, s.category ?? '', s.description ?? '', ...(s.tags ?? [])].some((v) => v.toLowerCase().includes(needle));
};

const fieldIds = (t: Template) => (t.fields ?? []).map((f) => f.id);

function savedSummary(l: SavedWithCollection): LabelSummary {
  const t = l.template;
  return {
    id: l.id,
    source: 'saved',
    name: t.name,
    media: mediaLabel(t.media),
    ...(t.category ? { category: t.category } : {}),
    ...(t.tags ? { tags: t.tags } : {}),
    ...(t.description ? { description: t.description } : {}),
    ...(l.collection ? { collection: l.collection } : {}),
    updatedAt: new Date(l.updatedAt).toISOString(),
    fields: fieldIds(t),
  };
}

function bundledSummary(e: CatalogEntry): LabelSummary {
  return {
    id: e.id,
    source: 'bundled',
    name: e.name,
    media: mediaLabel(e.media),
    ...(e.category ? { category: e.category } : {}),
    tags: e.tags,
    ...(e.description ? { description: e.description } : {}),
    fields: fieldIds(e.template),
  };
}

export function createAgentHost(deps: AgentHostDeps): AgentHost {
  const now = deps.now ?? Date.now;
  let printingAllowed = false;
  // Agent-visible revision: bumps on every document change, including the user's own edits.
  let revision = 0;
  let revisionStore: OpenDesignerHandle['store'] | null = null;
  let lastDocVersion = -1;

  const openDoc = (): OpenDocument | null => {
    const h = deps.designer.get();
    if (!h) return null;
    const s = h.store.getState();
    if (h.store !== revisionStore) {
      revisionStore = h.store;
      lastDocVersion = s.docVersion;
    } else if (s.docVersion !== lastDocVersion) {
      revision += s.docVersion > lastDocVersion ? s.docVersion - lastDocVersion : 1;
      lastDocVersion = s.docVersion;
    }
    return {
      labelId: h.labelId,
      template: s.doc,
      selection: [...s.selection],
      dirty: h.isDirty(),
      values: h.getValues(),
      revision,
    };
  };

  const findTemplate = async (id: string): Promise<{ label: LabelSummary; template: Template } | null> => {
    const saved = await deps.labels.getLabel(id);
    if (saved) return { label: savedSummary(saved), template: saved.template };
    const b = deps.bundled().find((e) => e.id === id);
    return b ? { label: bundledSummary(b), template: b.template } : null;
  };

  return {
    app: deps.app,

    async status() {
      const route = deps.router.current();
      const doc = openDoc();
      const saved = deps.labels.snapshot();
      const p = deps.printer.info();
      return {
        screen: route.screen,
        routeId: route.id,
        openDocument: doc && { labelId: doc.labelId, name: doc.template.name, dirty: doc.dirty, revision: doc.revision },
        library: {
          saved: saved.length,
          bundled: deps.bundled().length,
          agent: saved.filter((l) => l.collection === AGENT_COLLECTION).length,
        },
        printer: {
          connected: p.connected,
          ...(p.name !== undefined ? { name: p.name } : {}),
          ...(p.battery !== undefined ? { battery: p.battery } : {}),
          ...(p.busy !== undefined ? { busy: p.busy } : {}),
        },
        agentPrinting: printingAllowed ? 'allowed' : 'ask',
        registries: deps.registries?.() ?? [],
      };
    },

    async listLabels({ source, query, collection }) {
      const out: LabelSummary[] = [];
      if (source === 'all' || source === 'saved') {
        for (const l of deps.labels.snapshot()) {
          if (collection && l.collection !== collection) continue;
          out.push(savedSummary(l));
        }
      }
      if ((source === 'all' || source === 'bundled') && !collection) out.push(...deps.bundled().map(bundledSummary));
      return out.filter((s) => matches(s, query));
    },

    getLabel: findTemplate,

    async saveLabel(template, { id, collection }) {
      const existing = id ? await deps.labels.getLabel(id) : undefined;
      if (id && !existing) throw new AgentError(ErrorCode.NotFound, `No saved label with id "${id}" (omit id to create one)`);
      const t = now();
      if (existing) {
        const next: SavedWithCollection = { ...existing, template: { ...template, id: existing.id }, updatedAt: t };
        await deps.labels.putLabel(next);
        deps.notifyOverwrite(template.name, () => void deps.labels.putLabel(existing));
        return { id: existing.id, created: false };
      }
      const newId = deps.labels.newId();
      const doc: SavedWithCollection = {
        id: newId,
        template: { ...template, id: newId },
        createdAt: t,
        updatedAt: t,
        favorite: false,
        collection: collection || AGENT_COLLECTION,
      };
      await deps.labels.putLabel(doc);
      return { id: newId, created: true };
    },

    ...(deps.presets
      ? {
          async savePreset(labelId: string, name: string, values: Readonly<Record<string, FieldValue>>) {
            const presets = deps.presets!;
            const existed = presets.forTemplate(labelId).some((p) => p.name.toLowerCase() === name.toLowerCase());
            const saved = await presets.save(labelId, name, values);
            return { id: saved.id, created: !existed };
          },
        }
      : {}),

    async openLabel(id, screen) {
      if (!(await findTemplate(id))) throw new AgentError(ErrorCode.NotFound, `No label with id "${id}"`);
      deps.router.go(screen, id);
    },

    async navigate(screen, id) {
      if ((screen === 'edit' || screen === 'print') && !id) {
        throw new AgentError(ErrorCode.InvalidParams, `Screen "${screen}" needs a label id`);
      }
      if (id && !(await findTemplate(id))) throw new AgentError(ErrorCode.NotFound, `No label with id "${id}"`);
      deps.router.go(screen, id);
    },

    getOpenDocument: openDoc,

    editOpenDocument(label, recipe) {
      const h = deps.designer.get();
      if (!h) throw new AgentError(ErrorCode.NoOpenDocument, 'Open a label in the designer first');
      openDoc(); // baseline the revision counter for this store
      const before = h.store.getState();
      let selection: string[] = [...before.selection];
      let values: Record<string, FieldValue> = { ...h.getValues() };
      // The template mutates as an immer draft inside one transact (one undo step). Selection and preview values are
      // UI state: collected from the same recipe run and applied only if the recipe didn't throw.
      h.store.applyExternal(label, (template) => {
        const draft: DocumentDraft = { template: template as Template, selection, values };
        recipe(draft);
        selection = draft.selection;
        values = draft.values;
      });
      h.store.setUi({ selection });
      h.setValues(values);
      const doc = openDoc();
      if (!doc) throw new AgentError(ErrorCode.NoOpenDocument, 'The designer closed during the edit');
      return doc;
    },

    async confirmAndPrint(job) {
      const info = deps.printer.info();
      if (!info.connected) throw new AgentError(ErrorCode.PrinterUnavailable, 'No printer connected. Ask the user to connect the P1L in the app.');
      if (info.busy) throw new AgentError(ErrorCode.PrinterUnavailable, 'The printer is busy with another job.');
      if (!printingAllowed) {
        const answer = await deps.confirmPrint(job);
        if (!answer.ok) throw new AgentError(ErrorCode.Declined, 'The user declined the print.');
        if (answer.allowSession) printingAllowed = true;
      }
      const bitmaps = await deps.render(job.template, job.values, job.copies);
      const result = await deps.printer.print(bitmaps, job.template, job);
      if (result === 'cancelled') throw new AgentError(ErrorCode.Declined, 'The user cancelled the print.');
      if (result !== 'done') throw new AgentError(ErrorCode.PrinterUnavailable, 'The print failed. See the app for details.');
      return { printed: bitmaps.length };
    },

    subscribe(onChange) {
      let storeUnsub: (() => void) | null = null;
      const watchStore = () => {
        storeUnsub?.();
        storeUnsub = deps.designer.get()?.store.subscribe(onChange) ?? null;
      };
      watchStore();
      const unsubs = [
        deps.designer.onChange(() => {
          watchStore();
          onChange();
        }),
        deps.labels.subscribe(onChange),
        deps.router.onChange(onChange),
        deps.printer.onChange(onChange),
      ];
      return () => {
        storeUnsub?.();
        unsubs.forEach((u) => u());
      };
    },
  };
}

/** Media name for summaries: the preset key, or "W×L mm" for custom rolls (core v1.1). */
function mediaLabel(spec: unknown): string {
  if (typeof spec === 'string') return spec;
  const m = (spec ?? {}) as { size?: string; widthMm?: number; lengthMm?: number };
  if (m.widthMm && m.lengthMm) return `${m.widthMm}x${m.lengthMm}mm`;
  return m.size ?? 'custom';
}
