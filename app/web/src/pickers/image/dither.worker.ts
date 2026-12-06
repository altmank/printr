// Dithers the importer's preview off the main thread with core's own toBitmap1, so the preview is what prints.
// Deep import keeps the worker at a few kB (the package index pulls in zod, fonts and BLE).
import { toBitmap1, type DitherOptions } from '@p1l/core/render/dither.ts';

export interface DitherRequest {
  id: number;
  width: number;
  height: number;
  /** RGBA bytes, transferred. */
  rgba: ArrayBuffer;
  options: DitherOptions;
}

export type DitherResponse =
  | { id: number; ok: true; width: number; height: number; stride: number; data: ArrayBuffer }
  | { id: number; ok: false; message: string };

/** The bits of DedicatedWorkerGlobalScope used here (the app's tsconfig has the DOM lib, not WebWorker). */
interface WorkerScope {
  onmessage: ((e: MessageEvent<DitherRequest>) => void) | null;
  postMessage(message: DitherResponse, transfer?: Transferable[]): void;
}

const scope = self as unknown as WorkerScope;

scope.onmessage = (e) => {
  const { id, width, height, rgba, options } = e.data;
  try {
    const bm = toBitmap1(new Uint8ClampedArray(rgba), width, height, options);
    const data = bm.data.buffer as ArrayBuffer;
    const res: DitherResponse = { id, ok: true, width: bm.width, height: bm.height, stride: bm.stride, data };
    scope.postMessage(res, [data]);
  } catch (err) {
    const res: DitherResponse = { id, ok: false, message: err instanceof Error ? err.message : String(err) };
    scope.postMessage(res);
  }
};
