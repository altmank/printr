import type { DeviceInfo, Transport } from '../../src/transport/types.ts';

export interface RecordedWrite {
  readonly bytes: Uint8Array;
  /** Date.now() when write() was called (fake timers make this exact). */
  readonly at: number;
}

/** A Transport double that records every write (exact bytes, chunking, timing) and lets tests push status frames. */
export class RecordingTransport implements Transport {
  readonly kind = 'recording';
  maxChunk: number;
  chunkDelayMs: number;
  connected = false;
  readonly writes: RecordedWrite[] = [];
  /** Optional hook run inside write(), e.g. to throw or to drop the link mid-job. */
  onWrite: ((w: RecordedWrite, index: number) => void) | null = null;
  readonly #notify = new Set<(data: Uint8Array) => void>();
  readonly #drop = new Set<() => void>();

  constructor(maxChunk = 180, chunkDelayMs = 12) {
    this.maxChunk = maxChunk;
    this.chunkDelayMs = chunkDelayMs;
  }

  connects = 0;
  disconnects = 0;

  async connect(): Promise<DeviceInfo> {
    this.connects++;
    this.connected = true;
    return { id: 'fake-id', name: 'P1L-TEST(BLE)' };
  }

  async disconnect(): Promise<void> {
    if (this.connected) this.disconnects++;
    this.connected = false;
  }

  async write(chunk: Uint8Array): Promise<void> {
    if (!this.connected) throw new Error('not connected');
    if (chunk.length > this.maxChunk) throw new RangeError(`chunk ${chunk.length} > ${this.maxChunk}`);
    const w = { bytes: chunk.slice(), at: Date.now() };
    this.writes.push(w);
    this.onWrite?.(w, this.writes.length - 1);
  }

  onNotify(cb: (data: Uint8Array) => void): () => void {
    this.#notify.add(cb);
    return () => this.#notify.delete(cb);
  }

  onDisconnect(cb: () => void): () => void {
    this.#drop.add(cb);
    return () => this.#drop.delete(cb);
  }

  /** Push a status frame in the printer's real shape (`3A xx 94 00 yy 3C 00 0A`). */
  emitStatus(busy: boolean, level = 0x3c): void {
    const frame = Uint8Array.of(0x3a, busy ? 0x08 : 0x00, 0x94, 0x00, level, 0x3c, 0x00, 0x0a);
    for (const cb of [...this.#notify]) cb(frame);
  }

  #heartbeat: ReturnType<typeof setInterval> | undefined;

  /** Report busy now and every 400 ms, like the real printer while it prints. */
  startBusy(): void {
    this.emitStatus(true);
    clearInterval(this.#heartbeat);
    this.#heartbeat = setInterval(() => this.emitStatus(true), 400);
  }

  /** Stop the busy heartbeat; with `idleFrame` also send an idle frame (the real P1L sometimes doesn't). */
  stopBusy(idleFrame = true): void {
    clearInterval(this.#heartbeat);
    this.#heartbeat = undefined;
    if (idleFrame) this.emitStatus(false);
  }

  /** Simulate the link dropping (not an explicit disconnect). */
  dropLink(): void {
    this.connected = false;
    this.stopBusy(false);
    for (const cb of [...this.#drop]) cb();
  }

  /** All written bytes, concatenated. */
  bytes(): Uint8Array {
    const out = new Uint8Array(this.writes.reduce((n, w) => n + w.bytes.length, 0));
    let at = 0;
    for (const w of this.writes) {
      out.set(w.bytes, at);
      at += w.bytes.length;
    }
    return out;
  }
}
