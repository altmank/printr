/**
 * Transport: the only thing that moves bytes to a printer. Implementations:
 * - Tauri (btleplug) and Capacitor transports live in app/web/src/platform (Infra lane)
 * - test doubles.
 * The Printer chunks packets to `maxChunk` and paces writes by `chunkDelayMs`; a transport only writes what it is given.
 */
export interface DeviceInfo {
  /** Stable-ish device id (BLE id/address as the platform exposes it). */
  readonly id: string;
  /** Advertised name, e.g. "P1L-1234(BLE)". */
  readonly name: string;
}

export interface Transport {
  /** Short identifier for logs and UI, e.g. "tauri-ble", "capacitor-ble". */
  readonly kind: string;
  /** Largest chunk `write` accepts, in bytes (MTU − 3 where known; a safe default otherwise). */
  readonly maxChunk: number;
  /** Delay the Printer waits between chunks, in ms (the official app uses 12). */
  readonly chunkDelayMs: number;
  readonly connected: boolean;
  /**
   * Find (if needed) and connect to a printer, and subscribe to status notifications (ae02).
   * May show a platform device picker; must then be called from a user gesture.
   */
  connect(options?: { signal?: AbortSignal }): Promise<DeviceInfo>;
  disconnect(): Promise<void>;
  /** Write one chunk (≤ maxChunk) to the print characteristic (ae01) without response. */
  write(chunk: Uint8Array): Promise<void>;
  /** Status notifications (raw ae02 payloads). Returns an unsubscribe function. */
  onNotify(cb: (data: Uint8Array) => void): () => void;
  /** Called when the link drops (not on an explicit disconnect()). Returns an unsubscribe function. */
  onDisconnect(cb: () => void): () => void;
}

/** BLE identifiers of the P1L (docs/protocol.md). */
export const P1L_BLE = {
  namePrefix: 'P1L',
  service: '0000ae30-0000-1000-8000-00805f9b34fb',
  writeChar: '0000ae01-0000-1000-8000-00805f9b34fb',
  notifyChar: '0000ae02-0000-1000-8000-00805f9b34fb',
  /** Advertised (not used for printing) — include in scan filters if a platform needs an advertised UUID. */
  advertisedService: '0000af30-0000-1000-8000-00805f9b34fb',
  chunkDelayMs: 12,
} as const;
