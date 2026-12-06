import type { OpenFileOptions, PickedFile } from './types.ts';

/**
 * Open files with a hidden <input type=file>. Works in desktop browsers and in the Android WebView
 * (Capacitor routes it to the system picker). Resolves [] when the user cancels.
 */
export function openWithInput(opts: OpenFileOptions): Promise<PickedFile[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = opts.accept.join(',');
    input.multiple = opts.multiple ?? false;
    input.style.display = 'none';
    const finish = (files: PickedFile[]) => {
      input.remove();
      resolve(files);
    };
    input.addEventListener('change', () =>
      finish([...(input.files ?? [])].map((f) => ({ name: f.name, type: f.type, blob: f }))),
    );
    input.addEventListener('cancel', () => finish([]));
    document.body.append(input);
    input.click();
  });
}

/** Blob or string to base64 (no data: prefix), for Capacitor Filesystem. */
export async function toBase64(data: Blob | string): Promise<string> {
  const bytes = new Uint8Array(await (typeof data === 'string' ? new Blob([data]) : data).arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** True for the DOMException browsers throw when the user dismisses a picker or share sheet. */
export const isAbort = (e: unknown) => e instanceof DOMException && e.name === 'AbortError';
