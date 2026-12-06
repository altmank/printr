/**
 * Plain-browser parts of `Platform`: files, share, wake lock, back stack. The desktop app (desktop.ts, Tauri) builds on
 * these. A plain browser has no printing (Web Bluetooth was dropped for native BLE); it only serves Vite dev and
 * Playwright QA, which use the dev mock printer (`?mockPrinter=1`).
 */
import { BackStack } from './back-stack.ts';
import { isAbort, openWithInput } from './file-input.ts';
import {
  PlatformError,
  type Platform,
  type PrinterPlatform,
  type SaveFileOptions,
  type ShareOptions,
} from './types.ts';

/** No printers in a plain browser: always 'unsupported'. */
export const noPrinters: PrinterPlatform = {
  discovery: 'scan',
  availability: async () => 'unsupported',
  onAvailabilityChange: () => () => {},
  requestPermission: async () => 'unsupported',
  knownDevices: async () => [],
  forget: async () => {},
  openTransport: async () => {
    throw new PlatformError('bluetooth-unavailable', 'Printing needs the PrintR app');
  },
};

async function saveFile({ suggestedName, mimeType, data }: SaveFileOptions): Promise<'saved' | 'cancelled'> {
  const blob = typeof data === 'string' ? new Blob([data], { type: mimeType }) : data;
  const picker = (window as Window & { showSaveFilePicker?: (o: object) => Promise<FileSystemFileHandle> })
    .showSaveFilePicker;
  if (picker) {
    try {
      const handle = await picker({ suggestedName });
      const out = await handle.createWritable();
      await out.write(blob);
      await out.close();
      return 'saved';
    } catch (e) {
      if (isAbort(e)) return 'cancelled';
      throw new PlatformError('io', `Saving ${suggestedName} failed`, { cause: e });
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = suggestedName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  return 'saved';
}

export function createWebPlatform(version: string): Platform {
  const back = new BackStack();
  let wakeLock: WakeLockSentinel | null = null;
  return {
    kind: 'web',
    printers: noPrinters,
    files: { open: openWithInput, save: saveFile },
    share: {
      canShare: (opts) => typeof navigator.canShare === 'function' && navigator.canShare(toShareData(opts)),
      async share(opts) {
        try {
          await navigator.share(toShareData(opts));
          return 'shared';
        } catch (e) {
          if (isAbort(e)) return 'cancelled';
          throw new PlatformError('io', 'Share failed', { cause: e });
        }
      },
    },
    // Desktop has no haptics.
    haptics: { impact: () => {}, selection: () => {}, notify: () => {} },
    app: {
      onBack: (handler) => back.push(handler),
      async keepAwake(on) {
        if (on && !wakeLock) wakeLock = await navigator.wakeLock?.request('screen').catch(() => null);
        if (!on && wakeLock) {
          await wakeLock.release();
          wakeLock = null;
        }
      },
      openExternal: async (url) => void window.open(url, '_blank', 'noopener'),
      version: `${version} (web)`,
    },
  };
}

function toShareData(opts: ShareOptions): ShareData {
  return {
    title: opts.title,
    text: opts.text,
    files: opts.files?.map((f) => new File([f.data], f.name, { type: f.mimeType })),
  };
}
