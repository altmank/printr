/**
 * The Agent link transport: the app connects out to `printr-mcp` on this PC, says `hello`, then answers the bridge's
 * requests through the dispatcher and pushes `status` notifications. Off until the user turns it on.
 */
import { createDispatcher, type Dispatcher } from './dispatcher';
import type { AgentHost } from './host';
import {
  AgentError, DEFAULT_PORT, PROTOCOL_VERSION, WS_PATH, decodeMessage, isRequest, isResponse, toRpcError,
  type HelloParams, type RpcMessage, type RpcRequest, type RpcResponse, REFUSED_CLOSE_CODE
} from './protocol';

/** The part of a browser `WebSocket` the link uses, so tests can pass a fake. */
export interface WebSocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onopen: ((ev: Event) => void) | null;
  onmessage: ((ev: MessageEvent) => void) | null;
  onclose: ((ev: CloseEvent) => void) | null;
}

export interface Timers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface AgentLinkDeps {
  url?: string;
  createSocket?: (url: string) => WebSocketLike;
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
  timers?: Timers;
  log?: (message: string, detail?: unknown) => void;
}

export interface AgentLinkState {
  /** The user's switch, persisted. */
  readonly enabled: boolean;
  readonly phase: 'off' | 'connecting' | 'connected' | 'error';
  readonly bridgeUrl: string;
  /** The bridge, once it said `welcome`. */
  readonly peer?: { readonly name: string; readonly version: string; readonly sessionId: string };
  /** Why the link is waiting or failed, for the UI. */
  readonly error?: string;
}

export const ENABLED_KEY = 'printr.agentLink.enabled';
/** Close code the bridge uses to refuse a connection (not loopback, or another app already connected). */
export { REFUSED_CLOSE_CODE };
const BACKOFF_MS = [1000, 2000, 5000];
const BACKOFF_CAP_MS = 10000;
const STATUS_DEBOUNCE_MS = 250;
const OPEN = 1;

function defaultStorage(): Pick<Storage, 'getItem' | 'setItem'> | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** One outgoing connection to the bridge, with reconnects. Subscribe-able for React (`useSyncExternalStore`). */
export class AgentLink {
  private state: AgentLinkState;
  private readonly listeners = new Set<() => void>();
  private readonly createSocket: (url: string) => WebSocketLike;
  private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | null;
  private readonly timers: Timers;
  private readonly log: (message: string, detail?: unknown) => void;
  private host: AgentHost | null = null;
  private dispatch: Dispatcher | null = null;
  private socket: WebSocketLike | null = null;
  private helloId: number | null = null;
  private nextId = 1;
  private attempt = 0;
  private retryTimer: unknown = null;
  private statusTimer: unknown = null;
  private unsubscribeHost: (() => void) | null = null;

  constructor(deps: AgentLinkDeps = {}) {
    this.createSocket = deps.createSocket ?? ((url) => new WebSocket(url));
    this.storage = deps.storage === undefined ? defaultStorage() : deps.storage;
    this.timers = deps.timers ?? globalThis;
    this.log = deps.log ?? (() => {});
    const bridgeUrl = deps.url ?? `ws://localhost:${DEFAULT_PORT}${WS_PATH}`;
    this.state = { enabled: this.readEnabled(), phase: 'off', bridgeUrl };
  }

  readonly getState = (): AgentLinkState => this.state;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Attach the app and connect if the link is enabled. Calling it again with the same host does nothing. */
  start(host: AgentHost): void {
    if (this.host === host) return;
    this.teardown();
    this.host = host;
    this.dispatch = createDispatcher(host);
    this.attempt = 0;
    if (this.state.enabled) this.connect(false);
  }

  /** Close the connection and detach the app; the enabled switch is kept. */
  stop(): void {
    this.teardown();
    this.host = null;
    this.dispatch = null;
    this.update({ phase: 'off', peer: undefined, error: undefined });
  }

  /** Turn the link on (connect, or retry after an error) or off (disconnect). Persisted. */
  setEnabled(on: boolean): void {
    this.writeEnabled(on);
    if (!on) {
      this.teardown();
      this.update({ enabled: false, phase: 'off', peer: undefined, error: undefined });
      return;
    }
    this.update({ enabled: true });
    const live = this.state.phase === 'connecting' || this.state.phase === 'connected';
    if (!this.host || live) return;
    this.attempt = 0;
    this.connect(false);
  }

  disconnect(): void {
    this.setEnabled(false);
  }

  private connect(retry: boolean): void {
    this.teardown();
    const url = this.state.bridgeUrl;
    let socket: WebSocketLike;
    try {
      socket = this.createSocket(url);
    } catch (e) {
      this.update({ phase: 'error', peer: undefined, error: `can't connect to ${url}: ${e instanceof Error ? e.message : String(e)}` });
      return;
    }
    this.socket = socket;
    this.update(retry ? { phase: 'connecting', peer: undefined } : { phase: 'connecting', peer: undefined, error: undefined });
    socket.onopen = () => this.sendHello(socket);
    socket.onmessage = (ev) => this.onFrame(socket, ev.data);
    socket.onclose = (ev) => this.onClose(socket, ev.code, ev.reason);
  }

  private sendHello(socket: WebSocketLike): void {
    if (socket !== this.socket || !this.host) return;
    this.helloId = this.nextId++;
    const params: HelloParams = { protocol: PROTOCOL_VERSION, app: this.host.app };
    this.send(socket, { jsonrpc: '2.0', id: this.helloId, method: 'hello', params });
  }

  private onFrame(socket: WebSocketLike, data: unknown): void {
    if (socket !== this.socket) return;
    if (typeof data !== 'string') return this.log('agent link: ignored a binary frame');
    const m = decodeMessage(data);
    if (m instanceof AgentError) return this.log(`agent link: ignored a bad frame (${m.message})`, data);
    if (isRequest(m)) void this.answer(socket, m);
    else if (isResponse(m) && this.helloId !== null && m.id === this.helloId) this.onWelcome(socket, m);
  }

  private onWelcome(socket: WebSocketLike, m: RpcResponse): void {
    this.helloId = null;
    if ('error' in m) return this.halt(m.error.message);
    const w = m.result;
    if (!isObj(w) || !isObj(w.bridge) || typeof w.sessionId !== 'string') return this.halt('printr-mcp sent an invalid welcome');
    if (w.protocol !== PROTOCOL_VERSION) {
      return this.halt(`printr-mcp speaks protocol ${String(w.protocol)}, this app ${PROTOCOL_VERSION}; update the older one`);
    }
    const host = this.host;
    if (!host) return;
    this.attempt = 0;
    this.update({
      phase: 'connected',
      peer: { name: String(w.bridge.name), version: String(w.bridge.version), sessionId: w.sessionId },
      error: undefined,
    });
    this.unsubscribeHost = host.subscribe(() => this.scheduleStatus(socket));
    void this.pushStatus(socket);
  }

  private async answer(socket: WebSocketLike, req: RpcRequest): Promise<void> {
    const dispatch = this.dispatch;
    if (!dispatch) return;
    let reply: RpcResponse;
    try {
      reply = { jsonrpc: '2.0', id: req.id, result: await dispatch(req.method, req.params) };
    } catch (e) {
      reply = { jsonrpc: '2.0', id: req.id, error: toRpcError(e) };
    }
    this.send(socket, reply);
  }

  private scheduleStatus(socket: WebSocketLike): void {
    if (this.statusTimer !== null) this.timers.clearTimeout(this.statusTimer);
    this.statusTimer = this.timers.setTimeout(() => {
      this.statusTimer = null;
      void this.pushStatus(socket);
    }, STATUS_DEBOUNCE_MS);
  }

  private async pushStatus(socket: WebSocketLike): Promise<void> {
    const host = this.host;
    if (!host) return;
    try {
      this.send(socket, { jsonrpc: '2.0', method: 'status', params: { ...(await host.status()), app: host.app } });
    } catch (e) {
      this.log('agent link: reading the app status failed', e);
    }
  }

  private onClose(socket: WebSocketLike, code: number, reason: string): void {
    if (socket !== this.socket) return;
    this.teardown();
    if (code === REFUSED_CLOSE_CODE) {
      const why = reason || 'only apps on this PC can connect, one at a time';
      this.update({ phase: 'error', peer: undefined, error: `printr-mcp refused the connection: ${why}` });
      return;
    }
    const url = this.state.bridgeUrl;
    const delay = BACKOFF_MS[this.attempt] ?? BACKOFF_CAP_MS;
    this.attempt++;
    this.update({
      phase: 'connecting',
      peer: undefined,
      error: `Waiting for printr-mcp at ${url}. Start Claude Code in the repo (it launches printr-mcp).`,
    });
    this.retryTimer = this.timers.setTimeout(() => {
      this.retryTimer = null;
      this.connect(true);
    }, delay);
  }

  /** Stop for good (until the user turns the link on again). */
  private halt(message: string): void {
    this.teardown();
    this.update({ phase: 'error', peer: undefined, error: message });
  }

  private send(socket: WebSocketLike, message: RpcMessage): void {
    if (socket === this.socket && socket.readyState === OPEN) socket.send(JSON.stringify(message));
  }

  private teardown(): void {
    if (this.retryTimer !== null) this.timers.clearTimeout(this.retryTimer);
    if (this.statusTimer !== null) this.timers.clearTimeout(this.statusTimer);
    this.retryTimer = this.statusTimer = null;
    this.unsubscribeHost?.();
    this.unsubscribeHost = null;
    this.helloId = null;
    const socket = this.socket;
    this.socket = null;
    if (!socket) return;
    socket.onopen = socket.onmessage = socket.onclose = null;
    socket.close(1000);
  }

  private update(patch: Partial<AgentLinkState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }

  private readEnabled(): boolean {
    try {
      return this.storage?.getItem(ENABLED_KEY) === '1';
    } catch {
      return false;
    }
  }

  private writeEnabled(on: boolean): void {
    try {
      this.storage?.setItem(ENABLED_KEY, on ? '1' : '0');
    } catch (e) {
      this.log('agent link: could not save the setting', e);
    }
  }
}
