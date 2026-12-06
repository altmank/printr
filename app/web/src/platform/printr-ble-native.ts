/**
 * The app's own native plugin (app/web/android/app/src/main/java/tools/printr/app/PrintrBlePlugin.java): streams a
 * whole print job over the GATT link that @capacitor-community/bluetooth-le opened, with the chunk gap timed in
 * native code, so screen-dim or background JS throttling can't stretch it.
 */
import { registerPlugin } from '@capacitor/core';

export interface NativeJobRequest {
  deviceId: string;
  service: string;
  characteristic: string;
  /** Packets as hex; each is chunked separately at maxChunk. */
  packets: string[];
  maxChunk: number;
  gapMs: number;
  /** See JobPacing in types.ts. */
  at?: number[];
}

export interface NativeJobResult {
  writes: number;
  sendMs: number;
  /** Per chunk, ms from the job start. */
  trace: Array<{ start: number; end: number; len: number }>;
}

export interface NativeJobWriter {
  writeJob(req: NativeJobRequest): Promise<NativeJobResult>;
}

export const printrBle = registerPlugin<NativeJobWriter>('PrintrBle');

export const toHex = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
