/** Android (Capacitor) implementation of `Platform`. */
import { App } from '@capacitor/app';
import { capacitorRegistryCache, type FsApi } from './registry-native.ts';
import { closeHooks } from './before-close.ts';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { Share } from '@capacitor/share';
import { KeepAwake } from '@capacitor-community/keep-awake';
import { BackStack } from './back-stack.ts';
import { CapacitorBlePrinters, nativeBle } from './ble-capacitor.ts';
import { printrBle } from './printr-ble-native.ts';
import { registerPlugin } from '@capacitor/core';
import { androidUpdates, type UpdateNativeApi } from './updates-android.ts';
import { openWithInput, toBase64 } from './file-input.ts';
import { KnownDevices } from './known-devices.ts';
import { PlatformError, type Platform, type ShareOptions } from './types.ts';

/** Exported files land in Documents/PrintR. */
const EXPORT_DIR = 'PrintR';

const IMPACT = { light: ImpactStyle.Light, medium: ImpactStyle.Medium, heavy: ImpactStyle.Heavy } as const;
const NOTIFY = {
  success: NotificationType.Success,
  warning: NotificationType.Warning,
  error: NotificationType.Error,
} as const;

/** The share plugin rejects with "Share canceled" when the sheet is dismissed. */
const isShareCancel = (e: unknown) => e instanceof Error && /cancel/i.test(e.message);

/** Write share attachments to the cache dir; Share needs file:// URIs. */
async function cacheFiles(files: NonNullable<ShareOptions['files']>): Promise<string[]> {
  return Promise.all(
    files.map(async (f) => {
      const { uri } = await Filesystem.writeFile({
        path: `share/${f.name}`,
        data: await toBase64(f.data),
        directory: Directory.Cache,
        recursive: true,
      });
      return uri;
    }),
  );
}

export function createAndroidPlatform(version: string): Platform {
  const back = new BackStack();
  void App.addListener('backButton', ({ canGoBack }) => {
    if (back.dispatch()) return;
    if (canGoBack) history.back();
    else void App.exitApp();
  });
  // Backgrounding is the last reliable moment on Android: the OS may kill the app afterwards without warning.
  const beforeClose = closeHooks(() => void App.addListener('pause', () => void beforeClose.run(2000)));

  return {
    kind: 'android',
    printers: new CapacitorBlePrinters(nativeBle, new KnownDevices(localStorage), printrBle),
    registryCache: capacitorRegistryCache(Filesystem as unknown as FsApi, Directory.Data),
    updates: androidUpdates(registerPlugin<UpdateNativeApi>('PrintrUpdate'), version, () => beforeClose.run(2000)),
    files: {
      open: openWithInput,
      async save({ suggestedName, data }) {
        try {
          await Filesystem.writeFile({
            path: `${EXPORT_DIR}/${suggestedName}`,
            data: await toBase64(data),
            directory: Directory.Documents,
            recursive: true,
          });
          return 'saved';
        } catch (e) {
          throw new PlatformError('io', `Saving ${suggestedName} to Documents failed`, { cause: e });
        }
      },
    },
    share: {
      canShare: () => true,
      async share({ title, text, files }) {
        try {
          const uris = files?.length ? await cacheFiles(files) : undefined;
          await Share.share({ title, text, files: uris, dialogTitle: title });
          return 'shared';
        } catch (e) {
          if (isShareCancel(e)) return 'cancelled';
          throw new PlatformError('io', 'Share failed', { cause: e });
        }
      },
    },
    haptics: {
      impact: (style) => void Haptics.impact({ style: IMPACT[style] }).catch(() => {}),
      selection: () => void Haptics.selectionChanged().catch(() => {}),
      notify: (kind) => void Haptics.notification({ type: NOTIFY[kind] }).catch(() => {}),
    },
    app: {
      onBack: (handler) => back.push(handler),
      onBeforeClose: (cb) => beforeClose.add(cb),
      keepAwake: (on) => (on ? KeepAwake.keepAwake() : KeepAwake.allowSleep()),
      // Capacitor opens off-app navigations in the system browser.
      openExternal: async (url) => {
        window.location.href = url;
      },
      version: `${version} (android)`,
    },
  };
}
