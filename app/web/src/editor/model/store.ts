/**
 * The editor store: one immutable `Template` plus UI state, a useSyncExternalStore-compatible `subscribe/getState`,
 * and an undo/redo history built from immer patches.
 *
 * Every document change goes through `transact(label, recipe)` = one undo step. Calls with the same `coalesce` key
 * merge into the previous step while the burst lasts (drags, scrubs, typing); `endBurst()` (pointer-up, blur) or
 * `COALESCE_MS` of quiet ends it. External edits (the AI agent) use `applyExternal`, which is the same thing with the
 * selection pruned to ids that still exist.
 */
import { applyPatches, enablePatches, produceWithPatches, type Draft, type Patch } from 'immer';
import { EMPTY_REPORT, type EditorState, type Template, type UiState } from './types';
import { collectIds } from './tree';

enablePatches();

export const COALESCE_MS = 800;
export const HISTORY_LIMIT = 200;

export type Recipe = (draft: Draft<Template>) => void;

export interface TransactOptions {
  /** Merge with the previous step if it has the same key and the burst is still open. */
  coalesce?: string;
  /** Selection after the change (default: unchanged, pruned to existing ids). */
  select?: readonly string[];
}

interface HistoryEntry {
  label: string;
  patches: Patch[];
  inverse: Patch[];
  selBefore: readonly string[];
  selAfter: readonly string[];
  coalesce: string | undefined;
  at: number;
}

export interface EditorStore {
  getState(): EditorState;
  subscribe(listener: () => void): () => void;
  /** One undoable document change. Returns false when the recipe changed nothing. */
  transact(label: string, recipe: Recipe, opts?: TransactOptions): boolean;
  /** A batch from outside the UI (AgentHost): one undo step, selection preserved where the ids survive. */
  applyExternal(label: string, recipe: Recipe): boolean;
  /** Close the current coalescing burst (pointer-up, blur, Enter). */
  endBurst(): void;
  /** Non-undoable UI state. */
  setUi(patch: Partial<UiState> | ((s: EditorState) => Partial<UiState>)): void;
  undo(): void;
  redo(): void;
  /** Replace the document wholesale (load). Clears history. */
  load(doc: Template): void;
}

/** Monotonic clock, injectable for tests. */
export type Clock = () => number;

export function createEditorStore(doc: Template, ui: Partial<UiState> = {}, now: Clock = () => Date.now()): EditorStore {
  let undoStack: HistoryEntry[] = [];
  let redoStack: HistoryEntry[] = [];
  let burstOpen = false;
  const listeners = new Set<() => void>();

  let state: EditorState = {
    doc,
    docVersion: 0,
    selection: [],
    tool: 'select',
    view: { zoom: 1, panX: 0, panY: 0 },
    editingTextId: null,
    hoverId: null,
    paper: false,
    printDots: false,
    values: {},
    render: EMPTY_REPORT,
    ...ui,
    canUndo: false,
    canRedo: false,
    undoLabel: null,
    redoLabel: null,
  };

  const emit = () => {
    for (const l of listeners) l();
  };

  const historyFlags = () => ({
    canUndo: undoStack.length > 0,
    canRedo: redoStack.length > 0,
    undoLabel: undoStack.at(-1)?.label ?? null,
    redoLabel: redoStack.at(-1)?.label ?? null,
  });

  const prune = (sel: readonly string[], d: Template): readonly string[] => {
    const ids = collectIds(d);
    const kept = sel.filter((s) => ids.has(s));
    return kept.length === sel.length ? sel : kept;
  };

  const commit = (next: Partial<EditorState>) => {
    state = { ...state, ...next, ...historyFlags() };
    emit();
  };

  const transact: EditorStore['transact'] = (label, recipe, opts = {}) => {
    const [nextDoc, patches, inverse] = produceWithPatches(state.doc, recipe);
    if (patches.length === 0) {
      if (opts.select) commit({ selection: opts.select });
      return false;
    }
    const t = now();
    const selBefore = state.selection;
    const selAfter = prune(opts.select ?? state.selection, nextDoc);
    const top = undoStack.at(-1);
    if (opts.coalesce && burstOpen && top && top.coalesce === opts.coalesce && t - top.at <= COALESCE_MS) {
      top.patches = [...top.patches, ...patches];
      top.inverse = [...inverse, ...top.inverse];
      top.selAfter = selAfter;
      top.at = t;
    } else {
      undoStack.push({ label, patches, inverse, selBefore, selAfter, coalesce: opts.coalesce, at: t });
      if (undoStack.length > HISTORY_LIMIT) undoStack = undoStack.slice(-HISTORY_LIMIT);
    }
    burstOpen = opts.coalesce !== undefined;
    redoStack = [];
    const editing = state.editingTextId && !collectIds(nextDoc).has(state.editingTextId) ? null : state.editingTextId;
    commit({ doc: nextDoc, docVersion: state.docVersion + 1, selection: selAfter, editingTextId: editing });
    return true;
  };

  const step = (from: HistoryEntry[], to: HistoryEntry[], forward: boolean) => {
    const e = from.pop();
    if (!e) return;
    burstOpen = false;
    const doc2 = applyPatches(state.doc, forward ? e.patches : e.inverse);
    to.push(e);
    commit({
      doc: doc2,
      docVersion: state.docVersion + 1,
      selection: prune(forward ? e.selAfter : e.selBefore, doc2),
      editingTextId: null,
    });
  };

  return {
    getState: () => state,
    subscribe(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    transact,
    applyExternal(label, recipe) {
      burstOpen = false;
      const ok = transact(label, recipe);
      burstOpen = false;
      return ok;
    },
    endBurst() {
      burstOpen = false;
    },
    setUi(patch) {
      const p = typeof patch === 'function' ? patch(state) : patch;
      commit(p);
    },
    undo: () => step(undoStack, redoStack, false),
    redo: () => step(redoStack, undoStack, true),
    load(d) {
      undoStack = [];
      redoStack = [];
      burstOpen = false;
      commit({ doc: d, docVersion: state.docVersion + 1, selection: [], editingTextId: null, hoverId: null });
    },
  };
}
