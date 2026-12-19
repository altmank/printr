/**
 * AgentHost: what the app gives the Agent link. p1-ux implements it in `app/web/src/app/agent-host.ts` against the
 * library store, the editor store and the router; the agent module (this folder) does the rest: the wire protocol,
 * parameter checks, edit ops and validation. Previews are rendered by the bridge on the PC, not in the app.
 *
 * Rules for implementers:
 * - Throw `AgentError` (from `./protocol`) with a precise `ErrorCode` for expected failures (NotFound, NoOpenDocument,
 *   Declined, PrinterUnavailable). Anything else thrown becomes an Internal error that the agent sees verbatim.
 * - Never print without the user's OK: `confirmAndPrint` shows the confirm sheet unless the user allowed agent
 *   printing for this session.
 */
import type { FieldValue, Template } from '@p1l/core';
import type {
  AppKind, AppStatus, Capture, LabelSource, LabelSummary, OpenDocument, PrintResult, Screen,
} from './protocol';

/** The mutable view of the open document handed to an edit recipe (an immer draft inside the editor store). */
export interface DocumentDraft {
  template: Template;
  /** Selected element ids. */
  selection: string[];
  /** The designer's preview values. */
  values: Record<string, FieldValue>;
}

export interface PrintJob {
  readonly template: Template;
  readonly values: Readonly<Record<string, FieldValue>>;
  readonly copies: number;
  /** The label's display name for the confirm sheet ("Agent wants to print 2 × Pipe tag"). */
  readonly title: string;
}

export interface AgentHost {
  /** Identity sent in `hello`. `instanceId` must be stable per install (persist a random id). */
  readonly app: { readonly kind: AppKind; readonly name: string; readonly version: string; readonly instanceId: string };

  /** Everything in AppStatus except `app`, which the link fills in. */
  status(): Promise<Omit<AppStatus, 'app'>>;

  /** Saved labels and/or the bundled library. `query` matches name, tags, category (case-insensitive). */
  listLabels(filter: { readonly source: LabelSource | 'all'; readonly query?: string; readonly collection?: string }): Promise<readonly LabelSummary[]>;
  /** null when no label has that id. */
  getLabel(id: string): Promise<{ readonly label: LabelSummary; readonly template: Template } | null>;
  /**
   * Store an already validated template as a saved label. `id` given and existing: overwrite it, keeping the old
   * version recoverable (undo toast or history). Otherwise create a new label in `collection`, marked agent-made.
   */
  saveLabel(template: Template, options: { readonly id?: string; readonly collection: string }): Promise<{ readonly id: string; readonly created: boolean }>;

  /** Show a label in the designer or quick-print screen. Throw NotFound for unknown ids. */
  openLabel(id: string, screen: 'edit' | 'print'): Promise<void>;
  navigate(screen: Screen, id?: string): Promise<void>;

  /** The designer's open document, or null when the designer isn't showing one. */
  getOpenDocument(): OpenDocument | null;
  /**
   * Run `recipe` on the open document as **one undo step** labelled `label` (e.g. `store.transact(label, …)`).
   * If `recipe` throws, nothing changes and the error propagates. Throw NoOpenDocument when nothing is open.
   * Returns the document after the change.
   */
  editOpenDocument(label: string, recipe: (draft: DocumentDraft) => void): OpenDocument;

  /**
   * Ask the user (confirm sheet) unless agent printing is allowed this session, then print through the app's own
   * Printer. Throw Declined if the user says no, PrinterUnavailable if no printer is connected or ready.
   */
  confirmAndPrint(job: PrintJob): Promise<PrintResult>;

  /**
   * Optional: save a named preset (field values) for a label; same name (any case) updates it. The dispatcher has
   * already checked that the label exists and the values use its field ids. Without it: Unsupported.
   */
  savePreset?(labelId: string, name: string, values: Readonly<Record<string, FieldValue>>): Promise<{ readonly id: string; readonly created: boolean }>;

  /** Optional: a screenshot of the app's screen. Without it, the agent gets an Unsupported error. */
  captureScreen?(): Promise<Capture>;

  /** Call `onChange` when screen, open document, library or printer state changes. Returns unsubscribe. */
  subscribe(onChange: () => void): () => void;
}
