/**
 * The Agent link protocol, shared by both ends:
 * - `printr-mcp` (the PC bridge, `app/mcp`) and
 * - the label app's Agent link client (`app/web/src/agent`, which imports this file by relative path).
 *
 * Isomorphic: types and constants only, no Node or DOM APIs. Spec: `docs/agent-api.md`.
 *
 * Wire: JSON-RPC 2.0 over one WebSocket. The **app connects to the bridge** (reverse connection, so the phone needs
 * no server). The app's first message is the `hello` request; after `welcome`, the bridge sends {@link HostMethods}
 * requests and the app answers them. The app may send {@link AppNotifications} at any time.
 *
 * The bridge accepts loopback connections only: the desktop app on the same PC (and, optionally, a phone over
 * `adb reverse`, which is loopback too). There is no pairing code; the user turns the link on in the app.
 */
import type { Element } from '../../../core/src/schema/elements.ts';
import type { Field, FieldValue } from '../../../core/src/schema/fields.ts';
import type { Template } from '../../../core/src/schema/template.ts';

/** Bumped on any breaking change. Both ends refuse a different major version with a clear message. */
export const PROTOCOL_VERSION = 1;
/** Picked to avoid common dev ports (8787 is taken by local proxies such as billion-context). */
export const DEFAULT_PORT = 47878;
/** WebSocket path on the bridge: `ws://<host>:47878/p1l-agent`. */
export const WS_PATH = '/p1l-agent';
/** WebSocket close code the bridge uses to refuse a peer (not loopback). The app stops retrying. */
export const REFUSED_CLOSE_CODE = 4003;
/** Most copies one print request may ask for. */
export const MAX_COPIES = 20;
/** The collection agent-made labels go to by default (recoverable, clearly marked in the app). */
export const AGENT_COLLECTION = 'agent';

// ── JSON-RPC 2.0 envelope ────────────────────────────────────────────────────────────────────────────────

export type RpcId = number | string;

export interface RpcRequest<M extends string = string, P = unknown> {
  readonly jsonrpc: '2.0';
  readonly id: RpcId;
  readonly method: M;
  readonly params: P;
}

export interface RpcNotification<M extends string = string, P = unknown> {
  readonly jsonrpc: '2.0';
  readonly method: M;
  readonly params: P;
}

export interface RpcErrorObject {
  readonly code: number;
  readonly message: string;
  readonly data?: unknown;
}

export type RpcResponse<R = unknown> =
  | { readonly jsonrpc: '2.0'; readonly id: RpcId; readonly result: R }
  | { readonly jsonrpc: '2.0'; readonly id: RpcId | null; readonly error: RpcErrorObject };

export type RpcMessage = RpcRequest | RpcNotification | RpcResponse;

/**
 * Error codes. JSON-RPC's own codes, plus app codes (1000+) that tools turn into precise messages for agents.
 */
export const ErrorCode = {
  ParseError: -32700,
  InvalidRequest: -32600,
  MethodNotFound: -32601,
  InvalidParams: -32602,
  Internal: -32603,
  /** No label/element/field with that id. */
  NotFound: 1001,
  /** The template (or the result of an edit) fails validation. `data` is `Issue[]` (path, message, severity). */
  InvalidTemplate: 1002,
  /** The user declined in the app (e.g. the print confirmation). Not a failure of the agent. */
  Declined: 1003,
  /** No printer connected, or it is busy / out of paper / lid open. `data` may carry the printer status. */
  PrinterUnavailable: 1004,
  /** The command needs a document open in the designer. */
  NoOpenDocument: 1005,
  /** This app build or platform can't do it. */
  Unsupported: 1006,
  /** The bridge refused the connection (not loopback, or a second app while one is connected). */
  Unauthorized: 1007,
  /** Protocol major version mismatch. `data` is `{ expected, got }`. */
  VersionMismatch: 1008,
  /** The bridge has no app connected (bridge-side only, never sent by the app). */
  NoApp: 1009,
  /** A request got no answer in time. */
  Timeout: 1010,
} as const;
export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

/** A typed failure both ends throw and serialise as an {@link RpcErrorObject}. */
export class AgentError extends Error {
  override readonly name = 'AgentError';
  readonly code: number;
  readonly data?: unknown;
  constructor(code: number, message: string, data?: unknown) {
    super(message);
    this.code = code;
    this.data = data;
  }
  toJSON(): RpcErrorObject {
    return this.data === undefined ? { code: this.code, message: this.message } : { code: this.code, message: this.message, data: this.data };
  }
}

// ── Handshake ────────────────────────────────────────────────────────────────────────────────────────────

export type AppKind = 'desktop' | 'android';

export interface HelloParams {
  readonly protocol: number;
  readonly app: {
    readonly kind: AppKind;
    /** Shown to the agent: e.g. "PrintR on Chrome (Windows)". */
    readonly name: string;
    readonly version: string;
    /** Stable per install, so the bridge can tell a reconnect from a second device. */
    readonly instanceId: string;
  };
}

export interface WelcomeResult {
  readonly protocol: number;
  readonly bridge: { readonly name: string; readonly version: string };
  /** The session the bridge assigned; shown in the app's "Agent connected" sheet. */
  readonly sessionId: string;
}

// ── Domain types ─────────────────────────────────────────────────────────────────────────────────────────

/** App screens (hash routes in `app/web/src/app/routes.ts`). */
export type Screen = 'home' | 'print' | 'new' | 'edit' | 'settings';
export const SCREENS: readonly Screen[] = ['home', 'print', 'new', 'edit', 'settings'];

/** Where a label lives: the user's saved labels (IndexedDB) or the read-only bundled library. */
export type LabelSource = 'saved' | 'bundled';

export interface LabelSummary {
  /** Opaque id for get/open/print. Saved labels: the store id. Bundled: the template id (`pipes/flow-arrow`). */
  readonly id: string;
  readonly source: LabelSource;
  readonly name: string;
  /** Media size key, e.g. `30x50`, or `custom`. */
  readonly media: string;
  readonly category?: string;
  readonly tags?: readonly string[];
  readonly description?: string;
  /** Saved labels only. `agent` for labels an agent saved. */
  readonly collection?: string;
  /** ISO timestamp, saved labels only. */
  readonly updatedAt?: string;
  /** Field ids, so an agent can fill them for a print without fetching the template. */
  readonly fields?: readonly string[];
}

export interface OpenDocument {
  /** Saved-label id, or null for an unsaved new label. */
  readonly labelId: string | null;
  readonly template: Template;
  /** Selected element ids, in selection order. */
  readonly selection: readonly string[];
  /** Has unsaved changes. */
  readonly dirty: boolean;
  /** The designer's preview values for fields ("try values"). */
  readonly values: Readonly<Record<string, FieldValue>>;
  /** Increments on every change; lets an agent notice the user edited in between. */
  readonly revision: number;
}

/**
 * One edit to the open document. A list of ops is applied atomically as **one undo step**; if any op fails or the
 * result does not validate, nothing changes. Element ids are the template's stable `id`s.
 */
export type EditOp =
  /** Replace the whole template (keeps the document's identity, so it is still one undo step). */
  | { readonly op: 'replace'; readonly template: Template }
  /** Insert an element. `parent` is a group id (default: top level). `index` default: on top (end of list). */
  | { readonly op: 'add'; readonly element: Element; readonly parent?: string; readonly index?: number }
  /** Shallow-merge properties into an element. A `null` value removes that property. `id` and `type` can't change. */
  | { readonly op: 'update'; readonly id: string; readonly set: Readonly<Record<string, unknown>> }
  | { readonly op: 'remove'; readonly id: string }
  /** Move an element to another position (z-order) and optionally into another group (`parent: null` = top level). */
  | { readonly op: 'move'; readonly id: string; readonly index: number; readonly parent?: string | null }
  /** Shallow-merge template-level properties. `null` removes an optional property. */
  | { readonly op: 'setProps'; readonly set: Readonly<Partial<Record<TemplateProp, unknown>>> }
  /** Add a field, or replace the field with the same id. */
  | { readonly op: 'upsertField'; readonly field: Field }
  | { readonly op: 'removeField'; readonly id: string }
  /** Set (or with `null`, clear) the designer's preview value for a field. Not saved in the template. */
  | { readonly op: 'setValue'; readonly field: string; readonly value: FieldValue | null }
  /** Replace the selection. */
  | { readonly op: 'select'; readonly ids: readonly string[] };

export type EditOpKind = EditOp['op'];
export const EDIT_OPS: readonly EditOpKind[] = [
  'replace', 'add', 'update', 'remove', 'move', 'setProps', 'upsertField', 'removeField', 'setValue', 'select',
];

/** Template properties `setProps` may change (everything but `schema`, `id`, `fields` and `elements`). */
export type TemplateProp = 'name' | 'description' | 'tags' | 'category' | 'meta' | 'media' | 'layout' | 'zones' | 'defaults' | 'samples';
export const TEMPLATE_PROPS: readonly TemplateProp[] = [
  'name', 'description', 'tags', 'category', 'meta', 'media', 'layout', 'zones', 'defaults', 'samples',
];

export interface Capture {
  /** Base64 PNG (no `data:` prefix). */
  readonly png: string;
  readonly width: number;
  readonly height: number;
}

export interface PrinterInfo {
  /** print_label will work with no user action (an asleep link counts: the next print reconnects by itself). */
  readonly connected: boolean;
  /** BLE link right now: awake = connected or printing, asleep = idle-released, reconnects on the next print. */
  readonly link?: 'awake' | 'asleep';
  readonly name?: string;
  /** From the status bytes, when known. */
  readonly battery?: number;
  readonly busy?: boolean;
  readonly paperOut?: boolean;
  readonly lidOpen?: boolean;
}

/** A template registry the user configured in the app (p1l-registry/1). */
export interface RegistryInfo {
  readonly id: string;
  /** Base URL holding index.json. */
  readonly url: string;
  readonly name?: string;
  readonly enabled?: boolean;
  /**
   * The user's own registry ("my registry: keep values, push direct"): printr-mcp publishes straight to its main
   * branch and keeps field defaults and samples. Others get a pull request with filled-in values stripped.
   */
  readonly mine?: boolean;
}

export interface AppStatus {
  readonly app: HelloParams['app'];
  readonly screen: Screen;
  /** Label id in the route (edit/print), if any. */
  readonly routeId: string | null;
  readonly openDocument: { readonly labelId: string | null; readonly name: string; readonly dirty: boolean; readonly revision: number } | null;
  readonly library: { readonly saved: number; readonly bundled: number; readonly agent: number };
  readonly printer: PrinterInfo;
  /** `ask`: every agent print shows a confirmation sheet. `allowed`: the user allowed agent printing this session. */
  readonly agentPrinting: 'ask' | 'allowed';
  /**
   * The user's template registries (Settings › Template sources), in priority order. printr-mcp's list_registry and
   * publish_template use only these (or PRINTR_REGISTRIES / an explicit argument); there is no built-in registry.
   */
  readonly registries?: readonly RegistryInfo[];
}

export type PrintTarget =
  | { readonly id: string; readonly template?: undefined }
  | { readonly template: Template; readonly id?: undefined };

export type PrintParams = PrintTarget & {
  readonly values?: Readonly<Record<string, FieldValue>>;
  /** 1–20. Counter fields advance per copy. */
  readonly copies?: number;
};

export interface PrintResult {
  /** Labels actually printed. */
  readonly printed: number;
}

// ── Commands the bridge (or an in-app MCP endpoint) sends to the app ─────────────────────────────────────

export interface HostMethods {
  status: { params: Record<string, never>; result: AppStatus };
  listLabels: {
    params: { readonly source?: LabelSource | 'all'; readonly query?: string; readonly collection?: string };
    result: { readonly labels: readonly LabelSummary[] };
  };
  getLabel: { params: { readonly id: string }; result: { readonly label: LabelSummary; readonly template: Template } };
  /**
   * Validate and save as a saved label. New labels go to `collection` (default {@link AGENT_COLLECTION}).
   * `id` given and it exists: overwrite it (the app keeps the old version recoverable).
   */
  saveLabel: {
    params: { readonly template: Template; readonly id?: string; readonly collection?: string };
    result: { readonly id: string; readonly created: boolean };
  };
  /** Open a label in the designer (`edit`) or the quick-print screen (`print`). */
  openLabel: { params: { readonly id: string; readonly screen?: 'edit' | 'print' }; result: { readonly screen: Screen } };
  getOpenDocument: { params: Record<string, never>; result: { readonly document: OpenDocument | null } };
  /** Apply ops to the open document as one undo step. Fails with NoOpenDocument when the designer isn't open. */
  applyEdits: {
    params: { readonly ops: readonly EditOp[]; readonly label?: string; readonly baseRevision?: number };
    result: { readonly document: OpenDocument };
  };
  navigate: { params: { readonly screen: Screen; readonly id?: string }; result: { readonly screen: Screen } };
  /** A screenshot of the app's screen. Unsupported when the app can't capture itself. */
  captureScreen: { params: Record<string, never>; result: Capture };
  /** Print through the app's own printer connection. The app asks the user first unless agent printing is allowed. */
  print: { params: PrintParams; result: PrintResult };
  /**
   * Save named field values for a saved or bundled label (Quick print's preset chips). A preset of that label with the
   * same name (any case) is updated instead. Values must use the label's field ids.
   */
  savePreset: {
    params: { readonly labelId: string; readonly name: string; readonly values: Readonly<Record<string, FieldValue>> };
    result: { readonly id: string; readonly created: boolean };
  };
}


export type HostMethod = keyof HostMethods;
export type HostParams<M extends HostMethod> = HostMethods[M]['params'];
export type HostResult<M extends HostMethod> = HostMethods[M]['result'];
export const HOST_METHODS: readonly HostMethod[] = [
  'status', 'listLabels', 'getLabel', 'saveLabel', 'openLabel', 'getOpenDocument', 'applyEdits', 'navigate',
  'captureScreen', 'print', 'savePreset',
];

/** How the bridge (or an in-app MCP endpoint) calls the app. Implemented over WebSocket, or directly in-process. */
export interface HostClient {
  call<M extends HostMethod>(method: M, params: HostParams<M>): Promise<HostResult<M>>;
}

// ── Notifications the app sends ──────────────────────────────────────────────────────────────────────────

export interface AppNotifications {
  /** Sent after hello and whenever screen, open document, library counts or printer change (debounced). */
  status: AppStatus;
}

// ── Helpers ──────────────────────────────────────────────────────────────────────────────────────────────

export function isRequest(m: RpcMessage): m is RpcRequest {
  return 'method' in m && 'id' in m;
}

export function isNotification(m: RpcMessage): m is RpcNotification {
  return 'method' in m && !('id' in m);
}

export function isResponse(m: RpcMessage): m is RpcResponse {
  return !('method' in m) && 'id' in m;
}

/** Parse one frame. Returns an {@link AgentError} (ParseError / InvalidRequest) instead of throwing. */
export function decodeMessage(text: string): RpcMessage | AgentError {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return new AgentError(ErrorCode.ParseError, 'frame is not valid JSON');
  }
  if (typeof v !== 'object' || v === null || Array.isArray(v) || (v as { jsonrpc?: unknown }).jsonrpc !== '2.0') {
    return new AgentError(ErrorCode.InvalidRequest, 'not a JSON-RPC 2.0 message (batches are not supported)');
  }
  const o = v as Record<string, unknown>;
  if ('method' in o) {
    if (typeof o.method !== 'string') return new AgentError(ErrorCode.InvalidRequest, '"method" must be a string');
    if ('id' in o && typeof o.id !== 'number' && typeof o.id !== 'string') {
      return new AgentError(ErrorCode.InvalidRequest, '"id" must be a number or string');
    }
    return { ...o, params: o.params ?? {} } as RpcMessage;
  }
  if (!('id' in o) || (!('result' in o) && !('error' in o))) {
    return new AgentError(ErrorCode.InvalidRequest, 'a response needs "id" and "result" or "error"');
  }
  return o as unknown as RpcMessage;
}

/** Turn anything thrown into a wire error object. */
export function toRpcError(e: unknown): RpcErrorObject {
  if (e instanceof AgentError) return e.toJSON();
  // Plain {code, message} objects only: Error subclasses like DOMException carry unrelated numeric codes.
  if (e && typeof e === 'object' && !(e instanceof Error) && 'code' in e && 'message' in e && typeof (e as RpcErrorObject).code === 'number') {
    const r = e as RpcErrorObject;
    return r.data === undefined ? { code: r.code, message: r.message } : { code: r.code, message: r.message, data: r.data };
  }
  return { code: ErrorCode.Internal, message: e instanceof Error ? e.message : String(e) };
}

export function fromRpcError(e: RpcErrorObject): AgentError {
  return new AgentError(e.code, e.message, e.data);
}
