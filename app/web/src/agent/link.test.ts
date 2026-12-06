import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentHost } from './host';
import { AgentLink, ENABLED_KEY, REFUSED_CLOSE_CODE, type WebSocketLike } from './link';
import { DEFAULT_PORT, ErrorCode, PROTOCOL_VERSION, WS_PATH } from './protocol';

class FakeSocket implements WebSocketLike {
  readyState = 0;
  readonly sent: Record<string, unknown>[] = [];
  closedWith: number | undefined;
  onopen: ((ev: Event) => void) | null = null;
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onclose: ((ev: CloseEvent) => void) | null = null;

  constructor(readonly url: string) {}
  send(data: string): void {
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }
  close(code?: number): void {
    this.readyState = 3;
    this.closedWith = code;
  }
  open(): void {
    this.readyState = 1;
    this.onopen?.({} as Event);
  }
  receive(message: unknown): void {
    this.onmessage?.({ data: typeof message === 'string' ? message : JSON.stringify(message) } as MessageEvent);
  }
  drop(code = 1006, reason = ''): void {
    this.readyState = 3;
    this.onclose?.({ code, reason } as CloseEvent);
  }
}

const memoryStorage = (init: Record<string, string> = {}) => {
  const data = new Map(Object.entries(init));
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), data };
};

function fakeHost() {
  let onChange: (() => void) | null = null;
  let screen: 'home' | 'settings' = 'home';
  const host: AgentHost = {
    app: { kind: 'desktop', name: 'PrintR test', version: '0.0.0', instanceId: 'i-1' },
    status: async () => ({
      screen, routeId: null, openDocument: null, library: { saved: 0, bundled: 0, agent: 0 },
      printer: { connected: false }, agentPrinting: 'ask',
    }),
    listLabels: async () => [],
    getLabel: async () => null,
    saveLabel: async () => ({ id: 'x', created: true }),
    openLabel: async () => {},
    navigate: async () => {},
    getOpenDocument: () => null,
    editOpenDocument: () => {
      throw new Error('unused');
    },
    confirmAndPrint: async () => ({ printed: 0 }),
    subscribe: (fn) => {
      onChange = fn;
      return () => {
        onChange = null;
      };
    },
  };
  return {
    host,
    subscribed: () => onChange !== null,
    change: (next: 'home' | 'settings') => {
      screen = next;
      onChange?.();
    },
  };
}

const welcome = (id: unknown, protocol = PROTOCOL_VERSION) => ({
  jsonrpc: '2.0', id, result: { protocol, bridge: { name: 'printr-mcp', version: '1.2.3' }, sessionId: 's-1' },
});

function setup(opts: { enabled?: boolean } = {}) {
  const sockets: FakeSocket[] = [];
  const storage = memoryStorage(opts.enabled === false ? {} : { [ENABLED_KEY]: '1' });
  const link = new AgentLink({
    storage,
    createSocket: (url) => {
      const s = new FakeSocket(url);
      sockets.push(s);
      return s;
    },
  });
  const h = fakeHost();
  const last = () => sockets[sockets.length - 1]!;
  /** Open the latest socket and answer its hello. */
  const handshake = async () => {
    const s = last();
    if (s.readyState !== 1) s.open();
    s.receive(welcome(s.sent[0]!.id));
    await vi.advanceTimersByTimeAsync(0);
    return s;
  };
  return { link, sockets, storage, last, handshake, ...h };
}

const notifications = (s: FakeSocket) => s.sent.filter((m) => m.method === 'status' && !('id' in m));

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('enabling', () => {
  it('is off by default and connects nothing', () => {
    const { link, host, sockets } = setup({ enabled: false });
    link.start(host);
    expect(link.getState()).toEqual({ enabled: false, phase: 'off', bridgeUrl: `ws://localhost:${DEFAULT_PORT}${WS_PATH}` });
    expect(sockets).toEqual([]);
  });

  it('persists the switch and connects when turned on', () => {
    const { link, host, sockets, storage } = setup({ enabled: false });
    link.start(host);
    link.setEnabled(true);
    expect(storage.data.get(ENABLED_KEY)).toBe('1');
    expect(link.getState().phase).toBe('connecting');
    expect(sockets).toHaveLength(1);

    link.disconnect();
    expect(storage.data.get(ENABLED_KEY)).toBe('0');
    expect(link.getState()).toMatchObject({ enabled: false, phase: 'off' });
    expect(sockets[0]!.closedWith).toBe(1000);
  });

  it('reads the saved switch and connects on start', () => {
    const { link, host, sockets } = setup();
    expect(link.getState().enabled).toBe(true);
    link.start(host);
    link.start(host);
    expect(sockets).toHaveLength(1);
  });

  it('keeps the state object stable until something changes', () => {
    const { link, host } = setup();
    const listener = vi.fn();
    link.subscribe(listener);
    const before = link.getState();
    expect(link.getState()).toBe(before);
    link.start(host);
    expect(listener).toHaveBeenCalled();
    expect(link.getState()).not.toBe(before);
  });
});

describe('handshake', () => {
  it('sends hello on open and is connected after welcome', async () => {
    const { link, host, last, handshake } = setup();
    link.start(host);
    const s = last();
    s.open();
    expect(s.sent[0]).toMatchObject({ jsonrpc: '2.0', method: 'hello', params: { protocol: PROTOCOL_VERSION, app: host.app } });
    await handshake();
    expect(link.getState()).toMatchObject({
      phase: 'connected', peer: { name: 'printr-mcp', version: '1.2.3', sessionId: 's-1' }, error: undefined,
    });
  });

  it('stops on a version mismatch and does not retry until re-enabled', async () => {
    const { link, host, last, sockets } = setup();
    link.start(host);
    const s = last();
    s.open();
    s.receive({ jsonrpc: '2.0', id: s.sent[0]!.id, error: { code: ErrorCode.VersionMismatch, message: 'protocol 2 expected' } });
    expect(link.getState()).toMatchObject({ phase: 'error', error: 'protocol 2 expected' });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sockets).toHaveLength(1);

    link.setEnabled(true);
    expect(sockets).toHaveLength(2);
    expect(link.getState()).toMatchObject({ phase: 'connecting', error: undefined });
  });

  it('refuses a welcome with another protocol version', async () => {
    const { link, host, last } = setup();
    link.start(host);
    const s = last();
    s.open();
    s.receive(welcome(s.sent[0]!.id, PROTOCOL_VERSION + 1));
    expect(link.getState()).toMatchObject({ phase: 'error' });
    expect(link.getState().error).toContain(`protocol ${PROTOCOL_VERSION + 1}`);
  });

  it('treats close code 4003 as refused', () => {
    const { link, host, last, sockets } = setup();
    link.start(host);
    last().drop(REFUSED_CLOSE_CODE);
    expect(link.getState()).toMatchObject({ phase: 'error' });
    expect(link.getState().error).toContain('refused');
    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(1);
  });
});

describe('requests', () => {
  it('answers requests through the dispatcher, errors included', async () => {
    const { link, host, handshake } = setup();
    link.start(host);
    const s = await handshake();
    s.receive({ jsonrpc: '2.0', id: 7, method: 'getOpenDocument', params: {} });
    s.receive({ jsonrpc: '2.0', id: 'b', method: 'getLabel', params: { id: 'nope' } });
    await vi.advanceTimersByTimeAsync(0);
    expect(s.sent).toContainEqual({ jsonrpc: '2.0', id: 7, result: { document: null } });
    expect(s.sent).toContainEqual({ jsonrpc: '2.0', id: 'b', error: { code: ErrorCode.NotFound, message: 'no label "nope"' } });
  });

  it('ignores bad frames and stray responses', async () => {
    const log = vi.fn();
    const sockets: FakeSocket[] = [];
    const link = new AgentLink({ storage: memoryStorage({ [ENABLED_KEY]: '1' }), log, createSocket: (url) => {
      const s = new FakeSocket(url);
      sockets.push(s);
      return s;
    } });
    link.start(fakeHost().host);
    const s = sockets[0]!;
    s.open();
    s.receive('{not json');
    s.receive({ jsonrpc: '2.0', id: 999, result: {} });
    await vi.advanceTimersByTimeAsync(0);
    expect(s.sent).toHaveLength(1);
    expect(log).toHaveBeenCalledTimes(1);
    expect(link.getState().phase).toBe('connecting');
  });
});

describe('status notifications', () => {
  it('pushes status after welcome, then debounced on changes', async () => {
    const { link, host, handshake, change, subscribed } = setup();
    link.start(host);
    const s = await handshake();
    expect(notifications(s)).toEqual([{ jsonrpc: '2.0', method: 'status', params: expect.objectContaining({ screen: 'home', app: host.app }) }]);

    change('settings');
    change('settings');
    await vi.advanceTimersByTimeAsync(200);
    expect(notifications(s)).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(100);
    expect(notifications(s)).toHaveLength(2);
    expect(notifications(s)[1]!.params).toMatchObject({ screen: 'settings' });

    s.drop();
    expect(subscribed()).toBe(false);
  });
});

describe('reconnecting', () => {
  it('backs off 1, 2, 5, 10, 10 s while waiting, and resets after a welcome', async () => {
    const { link, host, sockets, last, handshake } = setup();
    link.start(host);
    const delays = [1000, 2000, 5000, 10000, 10000];
    for (const [i, ms] of delays.entries()) {
      last().drop();
      expect(link.getState()).toMatchObject({ phase: 'connecting' });
      expect(link.getState().error).toContain('Waiting for printr-mcp at ws://localhost:47878/p1l-agent');
      await vi.advanceTimersByTimeAsync(ms - 1);
      expect(sockets).toHaveLength(i + 1);
      await vi.advanceTimersByTimeAsync(1);
      expect(sockets).toHaveLength(i + 2);
    }

    await handshake();
    last().drop();
    await vi.advanceTimersByTimeAsync(1000);
    expect(sockets).toHaveLength(delays.length + 2);
  });

  it('stops retrying when disabled or stopped', async () => {
    const { link, host, sockets, last } = setup();
    link.start(host);
    last().drop();
    link.disconnect();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sockets).toHaveLength(1);

    link.setEnabled(true);
    last().drop();
    link.stop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sockets).toHaveLength(2);
    expect(link.getState()).toMatchObject({ enabled: true, phase: 'off' });
  });
});
