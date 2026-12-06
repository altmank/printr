import type { Bitmap1, MediaInfo } from '@p1l/core';
import type { PrinterDevice } from '@/platform';

/** One state for the whole printer UI (chip dot, connect sheet, print button). */
export type PrinterState =
  | 'unsupported' // no BLE here (Firefox, Safari): explain which browser to use
  | 'off' // Bluetooth adapter off
  | 'unauthorized' // permission denied
  | 'disconnected' // no printer chosen yet (or forgotten): show Connect
  | 'ready' // a known printer; the link may be asleep (released after a job) and the next print reconnects by itself
  | 'offline' // a known printer that isn't answering (switched off / out of range): calm, not an error
  | 'scanning' // Android scan running
  | 'connecting'
  | 'connected'
  | 'printing'
  | 'error'; // last action failed; `lastError` says why and what to do

/** A failure in words a person understands, plus the one thing to do about it (see `errors.ts`). */
export interface HumanError {
  /** Machine code: a `PlatformErrorCode`, a core `PrinterErrorCode`, or `'unknown'`. */
  readonly code: string;
  /** Short headline, e.g. "Printer not found". */
  readonly title: string;
  /** One or two sentences: what happened and what to try. */
  readonly message: string;
  /** Suggested fix, rendered as a button. */
  readonly action?: ErrorAction;
}

export type ErrorAction =
  | 'retry'
  | 'reconnect'
  | 'scan'
  | 'request-permission'
  | 'open-settings'
  | 'turn-on-bluetooth'
  | 'switch-browser';

export type JobStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';

export interface PrintJob {
  readonly id: number;
  /** Labels in the job (bitmaps × copies). */
  readonly total: number;
  /** Labels finished. */
  readonly done: number;
  /** Progress of the current label, 0–1 (bytes sent, then waiting for the printer). */
  readonly labelProgress: number;
  readonly status: JobStatus;
  readonly error?: HumanError;
}

export interface PrintRequestOptions {
  /**
   * The label media the bitmaps were rendered for. Each bitmap goes through core `toHeadBitmap(bitmap, media,
   * { offset: settings.printOffset })` before printing. Omit only for bitmaps already 384 dots wide (dev test patterns).
   */
  media?: Pick<MediaInfo, 'orientation' | 'headDots'> & Partial<Pick<MediaInfo, 'key' | 'widthMm' | 'lengthMm'>>;
  /** Each bitmap is printed this many times. Default 1. */
  copies?: number;
  onProgress?: (job: PrintJob) => void;
}

export interface PrintHandle {
  readonly jobId: number;
  /** Resolves with the final status ('done' | 'failed' | 'cancelled'); never rejects. */
  readonly done: Promise<JobStatus>;
  cancel(): void;
}

export interface PrinterSnapshot {
  readonly state: PrinterState;
  /** Connected (or connecting) device. */
  readonly device: PrinterDevice | null;
  /** Battery 0–100 when known. The status byte isn't decoded yet, so real printers report null. */
  readonly battery: number | null;
  readonly lastError: HumanError | null;
  /** Printers found by the running/last scan, strongest first (Android). */
  readonly found: readonly PrinterDevice[];
  /** Printers we may reconnect to, last-used first. */
  readonly known: readonly PrinterDevice[];
  /** Current or last job; null before the first print. */
  readonly job: PrintJob | null;
  /**
   * Epoch ms when the idle connection will be released (settings.keepConnectedMin), for the chip's
   * "Connected · 4 min" hint. null when not connected, while busy/printing, or keepConnectedMin is null (Always).
   */
  readonly releaseAt: number | null;
  /** True when the dev mock printer is active (`?mockPrinter=1` or the dev lab). */
  readonly mock: boolean;
}

export interface PrinterActions {
  /** Android: start an active scan (~15 s). */
  scan(): void;
  stopScan(): void;
  /** Connect to a found or known device. */
  connect(device: PrinterDevice): Promise<void>;
  /** Release the link now (Settings "Disconnect now"). The printer stays known; the next print reconnects. */
  disconnect(): Promise<void>;
  forget(deviceId: string): Promise<void>;
  requestPermission(): Promise<void>;
  openSettings(): Promise<void>;
  /** Queue labels. Waits for a connection (auto-reconnects to the last device) and runs one job at a time. */
  print(bitmaps: readonly Bitmap1[], options?: PrintRequestOptions): PrintHandle;
  /** Cancel a job (default: the running or first queued one). No-op if it already finished. */
  cancel(jobId?: number): void;
  /** Run the fix suggested by an error. */
  runAction(action: ErrorAction): Promise<void>;
  /** Clear `lastError` (dismiss). */
  clearError(): void;
}

export type UsePrinter = PrinterSnapshot & PrinterActions;
