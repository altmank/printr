/**
 * The WebSocket side of printr-mcp: label apps connect here (reverse connection) and answer HostMethods requests.
 * Loopback only. Several apps may connect (two browser tabs, or the desktop app plus a phone over adb reverse);
 * commands go to the most recently connected one unless a caller names an instance.
 */
import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  AgentError, DEFAULT_PORT, ErrorCode, PROTOCOL_VERSION, REFUSED_CLOSE_CODE, WS_PATH, decodeMessage, fromRpcError, isNotification,
  isRequest, isResponse, toRpcError,
  type AppStatus, type HelloParams, type HostClient, type HostMethod, type HostParams, type HostResult, type RpcId,
  type WelcomeResult,
} from './shared/protocol.ts';

export const BRIDGE_NAME = 'printr-mcp';
export const BRIDGE_VERSION = '0.1.0';

/** Per-method timeouts. Printing waits for the user to confirm on the app, so it gets much longer. */
const TIMEOUT_MS: Partial<Record<HostMethod, number>> = { print: 180_000, captureScreen: 30_000 };
const DEFAULT_TIMEOUT_MS = 15_000;
const HELLO_TIMEOUT_MS = 10_000;

export interface ConnectedApp extends HostClient {
  readonly sessionId: string;
  readonly app: HelloParams['app'];
  readonly connectedAt: Date;
  /** Latest status the app pushed, if any. */
  readonly lastStatus: AppStatus | undefined;
}

export interface BridgeOptions {
  port?: number;
  /** Bind address. Default 127.0.0.1. */
  host?: string;
  log?: (msg: string) => void;
}

interface Pending {
  resolve: (v: unknown) => void;
  reject: (e: AgentError) => void;
  timer: ReturnType<typeof setTimeout>;
}

function isLoopback(addr: string | undefined): boolean {
  if (!addr) return false;
  return addr === '::1' || addr.startsWith('127.') || addr.startsWith('::ffff:127.');
}

class AppConnection implements ConnectedApp {
  readonly sessionId = randomUUID().slice(0, 8);
  readonly connectedAt = new Date();
  app!: HelloParams['app'];
  lastStatus: AppStatus | undefined;
  private nextId = 1;
  private readonly pending = new Map<RpcId, Pending>();

  constructor(private readonly ws: WebSocket) {}

  call<M extends HostMethod>(method: M, params: HostParams<M>): Promise<HostResult<M>> {
    if (this.ws.readyState !== this.ws.OPEN) {
      return Promise.reject(new AgentError(ErrorCode.NoApp, 'the app disconnected'));
    }
    const id = this.nextId++;
    const timeoutMs = TIMEOUT_MS[method] ?? DEFAULT_TIMEOUT_MS;
    return new Promise<HostResult<M>>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new AgentError(ErrorCode.Timeout, `the app did not answer "${method}" within ${timeoutMs / 1000} s`));
      }, timeoutMs);
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
      this.ws.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
    });
  }

  settle(id: RpcId, result: unknown, error: AgentError | undefined): void {
    const p = this.pending.get(id);
    if (!p) return;
    this.pending.delete(id);
    clearTimeout(p.timer);
    if (error) p.reject(error);
    else p.resolve(result);
  }

  failAll(reason: string): void {
    for (const [id, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(new AgentError(ErrorCode.NoApp, reason));
      this.pending.delete(id);
    }
  }
}

/**
 * Origins allowed to connect: the dev/PWA server on localhost, the Tauri webview (`tauri://localhost` on macOS/Linux,
 * `http(s)://tauri.localhost` on Windows), Capacitor (`https://localhost`, `capacitor://localhost`), and non-browser
 * clients that send no Origin at all.
 */
export function isAllowedOrigin(origin: string | undefined): boolean {
  if (origin === undefined) return true;
  let u: URL;
  try {
    u = new URL(origin);
  } catch {
    return false;
  }
  if (u.protocol === 'tauri:' || u.protocol === 'capacitor:') return u.hostname === 'localhost';
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  return ['localhost', '127.0.0.1', '[::1]', 'tauri.localhost'].includes(u.hostname);
}

export class AppBridge {
  private wss: WebSocketServer | undefined;
  private readonly apps: AppConnection[] = [];
  private readonly log: (msg: string) => void;
  private listenError: string | undefined;
  readonly port: number;
  readonly host: string;

  constructor(options: BridgeOptions = {}) {
    this.port = options.port ?? DEFAULT_PORT;
    this.host = options.host ?? '127.0.0.1';
    this.log = options.log ?? (() => {});
  }

  get url(): string {
    return `ws://localhost:${this.port}${WS_PATH}`;
  }

  /** Why the bridge isn't listening (e.g. the port is taken by another printr-mcp), or undefined when it is. */
  get problem(): string | undefined {
    return this.listenError;
  }

  /** Start listening. Never throws: a busy port is reported through {@link problem} and in tool errors. */
  async start(): Promise<void> {
    await new Promise<void>((resolve) => {
      const wss = new WebSocketServer({ host: this.host, port: this.port, path: WS_PATH });
      wss.once('listening', () => {
        this.wss = wss;
        this.listenError = undefined;
        this.log(`agent link listening on ${this.url}`);
        resolve();
      });
      wss.once('error', (e: NodeJS.ErrnoException) => {
        this.listenError = e.code === 'EADDRINUSE'
          ? `port ${this.port} is in use, probably by printr-mcp in another Claude Code session. Close that session (or stop the other process) and restart this MCP server.`
          : `agent link failed to start: ${e.message}`;
        this.log(this.listenError);
        resolve();
      });
      wss.on('connection', (ws, req) => this.accept(ws, req));
    });
  }

  async stop(): Promise<void> {
    for (const a of this.apps) a.failAll('bridge stopped');
    const wss = this.wss;
    this.wss = undefined;
    if (!wss) return;
    for (const c of wss.clients) c.terminate();
    await new Promise<void>((resolve) => wss.close(() => resolve()));
  }

  /** Connected apps, most recent first. */
  list(): readonly ConnectedApp[] {
    return [...this.apps].reverse();
  }

  /**
   * The app to talk to: by session id, instance id or kind (`desktop`/`android`), else the most recent.
   * Throws NoApp with setup instructions when none is connected.
   */
  pick(target?: string): ConnectedApp {
    if (this.listenError) throw new AgentError(ErrorCode.NoApp, this.listenError);
    const apps = this.list();
    if (apps.length === 0) {
      throw new AgentError(
        ErrorCode.NoApp,
        `no label app is connected. Open PrintR (desktop: Start-Designer.cmd, or http://localhost:5173), go to Settings › Agent link and turn it on; it connects to ${this.url}.`,
      );
    }
    if (!target) return apps[0]!;
    const hit = apps.find((a) => a.sessionId === target || a.app.instanceId === target || a.app.kind === target);
    if (!hit) {
      throw new AgentError(ErrorCode.NoApp, `no connected app matches "${target}". Connected: ${apps.map(describeApp).join('; ')}`);
    }
    return hit;
  }

  private accept(ws: WebSocket, req: IncomingMessage): void {
    const remote = req.socket.remoteAddress;
    if (!isLoopback(remote)) {
      this.log(`refused agent link from ${remote ?? 'unknown'} (loopback only)`);
      ws.close(REFUSED_CLOSE_CODE, 'loopback only');
      return;
    }
    const origin = req.headers.origin;
    if (!isAllowedOrigin(origin)) {
      // A loopback socket can still come from any website open in the user's browser: only PrintR's own origins may pose as the app.
      this.log(`refused agent link from origin ${origin} (not a PrintR app)`);
      ws.close(REFUSED_CLOSE_CODE, 'origin not allowed');
      return;
    }
    const conn = new AppConnection(ws);
    let ready = false;
    const helloTimer = setTimeout(() => {
      if (!ready) ws.close(4008, 'no hello');
    }, HELLO_TIMEOUT_MS);

    ws.on('message', (raw) => {
      const msg = decodeMessage(String(raw));
      if (msg instanceof AgentError) {
        ws.send(JSON.stringify({ jsonrpc: '2.0', id: null, error: msg.toJSON() }));
        return;
      }
      if (!ready) {
        if (!isRequest(msg) || msg.method !== 'hello') {
          ws.send(JSON.stringify({ jsonrpc: '2.0', id: isRequest(msg) ? msg.id : null, error: { code: ErrorCode.InvalidRequest, message: 'send "hello" first' } }));
          return;
        }
        try {
          conn.app = checkHello(msg.params);
        } catch (e) {
          ws.send(JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: toRpcError(e) }));
          ws.close(4000, 'bad hello');
          return;
        }
        ready = true;
        clearTimeout(helloTimer);
        // A reconnect from the same install replaces its old connection.
        for (const old of this.apps.filter((a) => a.app.instanceId === conn.app.instanceId)) this.drop(old, 'replaced by a reconnect');
        this.apps.push(conn);
        const welcome: WelcomeResult = { protocol: PROTOCOL_VERSION, bridge: { name: BRIDGE_NAME, version: BRIDGE_VERSION }, sessionId: conn.sessionId };
        ws.send(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: welcome }));
        this.log(`app connected: ${describeApp(conn)}`);
        return;
      }
      if (isResponse(msg)) {
        if ('error' in msg) conn.settle(msg.id ?? -1, undefined, fromRpcError(msg.error));
        else conn.settle(msg.id, msg.result, undefined);
      } else if (isRequest(msg)) {
        ws.send(JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { code: ErrorCode.MethodNotFound, message: `the bridge has no method "${msg.method}"` } }));
      } else if (isNotification(msg) && msg.method === 'status') {
        conn.lastStatus = msg.params as AppStatus;
      }
    });
    ws.on('close', () => {
      clearTimeout(helloTimer);
      if (ready) this.drop(conn, 'the app disconnected');
    });
    ws.on('error', (e) => this.log(`agent link socket error: ${e.message}`));
  }

  private drop(conn: AppConnection, reason: string): void {
    const i = this.apps.indexOf(conn);
    if (i < 0) return;
    this.apps.splice(i, 1);
    conn.failAll(reason);
    this.log(`app disconnected: ${describeApp(conn)} (${reason})`);
  }
}

function checkHello(p: unknown): HelloParams['app'] {
  const h = p as Partial<HelloParams> | undefined;
  if (typeof h?.protocol !== 'number') throw new AgentError(ErrorCode.InvalidParams, 'hello needs "protocol"');
  if (h.protocol !== PROTOCOL_VERSION) {
    throw new AgentError(
      ErrorCode.VersionMismatch,
      `protocol ${h.protocol} is not supported by ${BRIDGE_NAME} (speaks ${PROTOCOL_VERSION}); update the ${h.protocol > PROTOCOL_VERSION ? 'bridge (git pull)' : 'app'}`,
      { expected: PROTOCOL_VERSION, got: h.protocol },
    );
  }
  const a = h.app;
  if (!a || (a.kind !== 'desktop' && a.kind !== 'android') || typeof a.name !== 'string' || typeof a.version !== 'string' || typeof a.instanceId !== 'string' || !a.instanceId) {
    throw new AgentError(ErrorCode.InvalidParams, 'hello.app needs kind (desktop|android), name, version and instanceId');
  }
  return { kind: a.kind, name: a.name, version: a.version, instanceId: a.instanceId };
}

export function describeApp(a: ConnectedApp): string {
  return `${a.app.name} (${a.app.kind}, v${a.app.version}, session ${a.sessionId})`;
}
