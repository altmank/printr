import type { Bitmap1 } from '../bitmap.ts';
import type { DeviceInfo } from '../transport/types.ts';

/** Decoded ae02 notification (docs/protocol.md "Status notifications"; mostly still unknown). */
export interface PrinterStatus {
  /** Raw 8-byte payload, hex. Always present. */
  readonly raw: string;
  /** Byte 1 bit 3. Undefined when the frame isn't the known `3A .. 0A` shape. */
  readonly busy?: boolean;
  /** Byte 4 (dips while printing; probably voltage/battery). Raw value, not a percentage. */
  readonly level?: number;
  /** When it arrived (ms since epoch). */
  readonly at: number;
}

export type PrintPhase = 'connecting' | 'sending' | 'printing' | 'done';

export interface PrintProgress {
  readonly phase: PrintPhase;
  /** Bytes written so far / total bytes of the job. */
  readonly sent: number;
  readonly total: number;
}

export interface PrintOptions {
  onProgress?: (p: PrintProgress) => void;
  signal?: AbortSignal;
  /** Fail if the printer stays busy longer than this (ms). Default 20000 (the official app's timeout). */
  timeoutMs?: number;
}

/** Errors thrown by Printer carry a machine-readable code. */
export type PrinterErrorCode = 'not-connected' | 'disconnected' | 'timeout' | 'aborted' | 'bad-bitmap' | 'transport';

export interface PrinterApi {
  readonly device: DeviceInfo | null;
  readonly connected: boolean;
  /** Latest status notification, or null before the first one. */
  readonly status: PrinterStatus | null;
  connect(options?: { signal?: AbortSignal }): Promise<DeviceInfo>;
  disconnect(): Promise<void>;
  /** Encode and send one label. Resolves when the printer reports not-busy (or after a safe gap if it never reports). */
  print(bitmap: Bitmap1, options?: PrintOptions): Promise<void>;
  /** Subscribe to status updates. Returns an unsubscribe function. */
  onStatus(cb: (s: PrinterStatus) => void): () => void;
}
