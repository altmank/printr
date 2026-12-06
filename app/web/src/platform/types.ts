/**
 * Platform contract between the UI (UX lane) and the host (Infra lane).
 *
 * The UI only talks to the host through `Platform`. Infra provides implementations:
 *   - web (desktop Chrome/Edge PWA): Web Bluetooth, File System Access / <input type=file>, Web Share.
 *   - android (Capacitor): native BLE plugin, Filesystem/Share plugins, haptics, hardware back.
 * and a selector in `platform/index.ts`:  `export function getPlatform(): Platform` (memoised, sync).
 *
 * Rules:
 *   - No method throws for "user cancelled": return the documented cancelled value instead.
 *   - Real failures reject with `PlatformError` so the UI can say what to do.
 *   - Nothing here knows about labels or the printer protocol; that is @p1l/core's job.
 */

// ---------------------------------------------------------------- transport

/**
 * Byte pipe to one printer: core's `Transport` (app/core/src/transport/types.ts). `Printer` from core does the
 * packetising, pacing and status parsing on top of it. `maxChunk` is final only after `connect()` (MTU − 3 on Android).
 */
import type { RegistryCache, Transport } from '@p1l/core';
import type { TemplatePublisher } from './registry-native.ts';
export type PrinterTransport = Transport;

// ---------------------------------------------------------------- printers

export interface PrinterDevice {
  /** Stable per platform: BLE address on Android, Web Bluetooth device id on desktop. */
  readonly id: string;
  /** Advertised name, e.g. "P1L-3A1F". */
  readonly name: string;
  /** Signal strength while scanning (Android only). */
  readonly rssi?: number;
}

export type BluetoothAvailability =
  | 'ready'
  | 'off' // adapter present but switched off: UI shows "Turn on Bluetooth"
  | 'unauthorized' // permissions denied: UI offers requestPermission() / app settings
  | 'unsupported'; // no BLE (e.g. Firefox, Safari): UI explains which browser to use

export interface ScanHandle {
  /** Stop early. Scans also stop on their own after `timeoutMs`. */
  stop(): void;
  /** Resolves when the scan ends (timeout or stop()). */
  readonly done: Promise<void>;
}

export interface PrinterPlatform {
  /** How a printer is discovered. Always 'scan' now: the app lists nearby printers itself (Android, Tauri). */
  readonly discovery: 'scan';

  availability(): Promise<BluetoothAvailability>;
  /** Subscribe to availability changes (adapter toggled, permission granted). Returns unsubscribe. */
  onAvailabilityChange(cb: (a: BluetoothAvailability) => void): () => void;
  /** Ask for BLE permissions (Android 12+: BLUETOOTH_SCAN + BLUETOOTH_CONNECT). Web resolves 'ready'/'unsupported'. */
  requestPermission(): Promise<BluetoothAvailability>;
  /** Open the OS / app settings page for Bluetooth permissions, when the user denied them for good. */
  openSettings?(): Promise<void>;

  /** discovery === 'scan': active scan for names starting with "P1L" (10–20 s; see CLAUDE.md). Duplicates are merged; `onFound` fires again when rssi changes. */
  scan?(opts: { timeoutMs?: number; onFound: (d: PrinterDevice) => void }): ScanHandle;

  /** Printers this app may reconnect to without asking again (last-used first). May be empty. */
  knownDevices(): Promise<PrinterDevice[]>;
  /** Forget a known printer. */
  forget(deviceId: string): Promise<void>;

  /** Create a transport for a device. Does not connect; `Printer` calls `connect()`. */
  openTransport(device: PrinterDevice): Promise<PrinterTransport>;
}

// ---------------------------------------------------------------- files

export interface PickedFile {
  readonly name: string;
  /** MIME type when known, else '' (the UI also checks the extension). */
  readonly type: string;
  readonly blob: Blob;
}

export interface OpenFileOptions {
  /** e.g. ['image/*'] or ['.json', 'application/json']. */
  accept: string[];
  multiple?: boolean;
}

export interface SaveFileOptions {
  suggestedName: string; // "pipe-tag.p1l.json"
  mimeType: string;
  data: Blob | string;
}

export interface FilePlatform {
  /** Resolves [] when cancelled. */
  open(opts: OpenFileOptions): Promise<PickedFile[]>;
  /** Desktop: save dialog / download. Android: Documents or a share-to-save flow. */
  save(opts: SaveFileOptions): Promise<'saved' | 'cancelled'>;
}

// ---------------------------------------------------------------- share

export interface ShareOptions {
  title?: string;
  text?: string;
  files?: { name: string; mimeType: string; data: Blob }[];
}

export interface SharePlatform {
  /** Whether `share` can carry these options (files may be unsupported on desktop). */
  canShare(opts: ShareOptions): boolean;
  share(opts: ShareOptions): Promise<'shared' | 'cancelled'>;
}

// ---------------------------------------------------------------- device feel

export interface HapticsPlatform {
  /** Snap to guide, toggle, print sent. No-op where unsupported. */
  impact(style: 'light' | 'medium' | 'heavy'): void;
  /** Stepping through values (stepper, segmented control). */
  selection(): void;
  /** Print done / failed. */
  notify(kind: 'success' | 'warning' | 'error'): void;
}

export interface AppPlatform {
  /**
   * Android hardware/gesture back. Handlers are a stack: the latest registered runs first and returns
   * true if it handled the event (closed a sheet). If none handles it, the platform goes back / exits.
   * Web: never fires (browser history handles back). Returns unregister.
   */
  onBack(handler: () => boolean): () => void;
  /** Keep the screen on during a print job. */
  keepAwake(on: boolean): Promise<void>;
  /** Open a URL outside the app (licences, help). */
  openExternal(url: string): Promise<void>;
  /** App version shown in Settings, e.g. "0.1.0 (web)". */
  readonly version: string;
  /**
   * Run `cb` before the app goes away (flush autosave). Desktop: on window close, all callbacks awaited, capped at
   * ~2 s, then the window closes. Android: on pause/backgrounding, fire and forget (the OS may kill a background app).
   * Browser: absent (use pagehide). Returns unregister.
   */
  onBeforeClose?(cb: () => Promise<void> | void): () => void;
}

// ---------------------------------------------------------------- native job pacing

/**
 * How a native transport paces a whole job (Tauri ble_write_job, Android PrintrBle.writeJob). Each packet is chunked
 * on its own at `maxChunk`.
 * - `at` (one entry per chunk, ms after the first write's start): chunk i starts at max(t0 + at[i], end of chunk
 *   i−1); `gapMs` is ignored. A length mismatch is rejected before anything is written.
 * - without `at`: Android waits for the stack to accept each write, then `gapMs` (the official app's loop);
 *   desktop uses a constant start-to-start cadence (TauriBleTransport.jobPeriodMs, measured from that loop).
 */
export interface JobPacing {
  maxChunk?: number;
  gapMs?: number;
  at?: readonly number[];
}

/** Chunks a job makes at `maxChunk` (each packet chunked on its own). */
export function chunkCount(packets: readonly Uint8Array[], maxChunk: number): number {
  return packets.reduce((n, p) => n + Math.ceil(p.length / Math.max(1, maxChunk)), 0);
}

// ---------------------------------------------------------------- updates

/** A newer release than the running app. */
export interface AvailableUpdate {
  /** e.g. "0.2.0" */
  readonly version: string;
  /** Release notes (markdown), if the release has them. */
  readonly notes?: string;
  /** ISO date of the release. */
  readonly date?: string;
  /**
   * Download, verify and install. Call only when no print is running; it flushes `app.onBeforeClose` callbacks
   * before the app goes away.
   * - 'restart' (desktop): signature-checked download, then the installer replaces the app and restarts it.
   *   The promise usually never resolves because the process exits.
   * - 'system-installer' (Android): sha256-checked download, then Android's own confirm sheet. Resolves when the
   *   sheet is shown; the app restarts only if the user confirms.
   * Rejects with an UpdateError: `network`, `verify-failed` (bad signature / sha256), `permission-denied` (Android: "install
   * unknown apps" not allowed for PrintR yet; the platform has already opened that settings page), `io`.
   */
  install(onProgress?: (received: number, total: number | null) => void): Promise<void>;
}

export type UpdateErrorCode = 'network' | 'verify-failed' | 'permission-denied' | 'io';

/** Thrown by update checks and installs. `message` is technical; the UI maps `code` to user-facing text. */
export class UpdateError extends Error {
  readonly code: UpdateErrorCode;
  constructor(code: UpdateErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'UpdateError';
    this.code = code;
  }
}

export interface UpdatePlatform {
  readonly installKind: 'restart' | 'system-installer';
  /** Version of the running app, e.g. "0.1.0". */
  readonly currentVersion: string;
  /** Ask GitHub for the latest release. Resolves null when up to date. Rejects with an UpdateError (`network`). */
  check(): Promise<AvailableUpdate | null>;
}

// ---------------------------------------------------------------- root

export type PlatformKind = 'web' | 'android' | 'desktop';

export interface Platform {
  readonly kind: PlatformKind;
  readonly printers: PrinterPlatform;
  readonly files: FilePlatform;
  readonly share: SharePlatform;
  readonly haptics: HapticsPlatform;
  readonly app: AppPlatform;
  /** Persistent native cache for template registry sync (Android, desktop). Absent in a plain browser: use IndexedDB. */
  readonly registryCache?: RegistryCache;
  /** Publish templates to GitHub with the user's `gh` login. Desktop app only. */
  readonly publisher?: TemplatePublisher;
  /** Self-update from GitHub Releases. Desktop (Tauri updater) and Android (APK + system installer); absent on web. */
  readonly updates?: UpdatePlatform;
}

export type PlatformErrorCode =
  | 'bluetooth-unavailable'
  | 'permission-denied'
  | 'device-not-found'
  | 'connect-failed'
  | 'disconnected'
  | 'write-failed'
  | 'timeout'
  | 'io';

/** Thrown (rejected) for real failures. `message` is technical; the UI maps `code` to user-facing text. */
export class PlatformError extends Error {
  readonly code: PlatformErrorCode;
  constructor(code: PlatformErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'PlatformError';
    this.code = code;
  }
}
