import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { AppBridge } from '../src/bridge.ts';
import { ErrorCode, PROTOCOL_VERSION, WS_PATH, type RpcMessage } from '../src/shared/protocol.ts';

const app = { kind: 'desktop' as const, name: 'Test app', version: '0.0.1', instanceId: 'inst-1' };
let bridge: AppBridge | undefined;
const sockets: WebSocket[] = [];

afterEach(async () => {
  for (const s of sockets.splice(0)) s.terminate();
  await bridge?.stop();
  bridge = undefined;
});

async function startBridge(): Promise<AppBridge> {
  bridge = new AppBridge({ port: 20000 + Math.floor(Math.random() * 20000) });
  await bridge.start();
  expect(bridge.problem).toBeUndefined();
  return bridge;
}

function connect(b: AppBridge): Promise<{ ws: WebSocket; next: () => Promise<RpcMessage> }> {
  const ws = new WebSocket(`ws://127.0.0.1:${b.port}${WS_PATH}`);
  sockets.push(ws);
  const queue: RpcMessage[] = [];
  const waiters: ((m: RpcMessage) => void)[] = [];
  ws.on('message', (raw) => {
    const m = JSON.parse(String(raw)) as RpcMessage;
    const w = waiters.shift();
    if (w) w(m); else queue.push(m);
  });
  const next = () => new Promise<RpcMessage>((r) => { const m = queue.shift(); if (m) r(m); else waiters.push(r); });
  return new Promise((resolve, reject) => {
    ws.once('open', () => resolve({ ws, next }));
    ws.once('error', reject);
  });
}

async function hello(b: AppBridge, protocol = PROTOCOL_VERSION, instanceId = app.instanceId) {
  const c = await connect(b);
  c.ws.send(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'hello', params: { protocol, app: { ...app, instanceId } } }));
  return { ...c, reply: await c.next() };
}

const until = async (cond: () => boolean) => {
  for (let i = 0; i < 100 && !cond(); i++) await new Promise((r) => setTimeout(r, 10));
};

describe('AppBridge', () => {
  it('explains how to connect when no app is there', async () => {
    const b = await startBridge();
    expect(() => b.pick()).toThrowError(/Settings › Agent link/);
  });

  it('welcomes an app and relays calls both ways', async () => {
    const b = await startBridge();
    const { ws, next, reply } = await hello(b);
    expect(reply).toMatchObject({ id: 1, result: { protocol: PROTOCOL_VERSION, bridge: { name: 'printr-mcp' } } });
    await until(() => b.list().length === 1);
    const pending = b.pick().call('status', {});
    const req = await next();
    expect(req).toMatchObject({ method: 'status' });
    ws.send(JSON.stringify({ jsonrpc: '2.0', id: (req as { id: number }).id, result: { screen: 'home' } }));
    await expect(pending).resolves.toEqual({ screen: 'home' });
  });

  it('turns app errors into AgentErrors', async () => {
    const b = await startBridge();
    const { ws, next } = await hello(b);
    await until(() => b.list().length === 1);
    const pending = b.pick().call('getLabel', { id: 'x' });
    const req = (await next()) as { id: number };
    ws.send(JSON.stringify({ jsonrpc: '2.0', id: req.id, error: { code: ErrorCode.NotFound, message: 'no label "x"' } }));
    await expect(pending).rejects.toMatchObject({ code: ErrorCode.NotFound, message: 'no label "x"' });
  });

  it('refuses a different protocol version', async () => {
    const b = await startBridge();
    const { reply } = await hello(b, PROTOCOL_VERSION + 1);
    expect(reply).toMatchObject({ error: { code: ErrorCode.VersionMismatch } });
    expect(b.list()).toHaveLength(0);
  });

  it('fails pending calls when the app disconnects, and a reconnect replaces the old session', async () => {
    const b = await startBridge();
    const first = await hello(b);
    await until(() => b.list().length === 1);
    const pending = b.pick().call('status', {});
    const failed = expect(pending).rejects.toMatchObject({ code: ErrorCode.NoApp });
    await first.next();
    await hello(b);
    await failed;
    await until(() => b.list().length === 1);
    expect(b.list()).toHaveLength(1);
  });

  it('reports a busy port instead of throwing', async () => {
    const a = await startBridge();
    const b2 = new AppBridge({ port: a.port });
    await b2.start();
    expect(b2.problem).toMatch(/in use/);
    expect(() => b2.pick()).toThrowError(/in use/);
  });
});

describe('isAllowedOrigin', () => {
  it('lets PrintR origins in (browser dev server, Tauri, Capacitor, non-browser) and keeps websites out', async () => {
    const { isAllowedOrigin } = await import('../src/bridge.ts');
    for (const o of [undefined, 'http://localhost:5173', 'http://127.0.0.1:4173', 'tauri://localhost', 'http://tauri.localhost', 'https://tauri.localhost', 'capacitor://localhost', 'https://localhost']) {
      expect(isAllowedOrigin(o), String(o)).toBe(true);
    }
    for (const o of ['https://evil.example', 'http://localhost.evil.example', 'null', 'file://', 'chrome-extension://abc']) {
      expect(isAllowedOrigin(o), o).toBe(false);
    }
  });

  it('closes a socket from a website origin', async () => {
    bridge = new AppBridge({ port: 20000 + Math.floor(Math.random() * 20000) });
    await bridge.start();
    const ws = new WebSocket(`ws://127.0.0.1:${bridge.port}${WS_PATH}`, { origin: 'https://evil.example' });
    sockets.push(ws);
    const code = await new Promise<number>((r) => ws.once('close', (c) => r(c)));
    expect(code).toBe(4003);
  });
});
