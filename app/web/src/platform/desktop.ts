/**
 * Desktop app (Tauri 2, app/desktop): the browser platform for files/share/app, with native BLE printers.
 * WebView2 is Chromium, so file pickers and downloads work as in Edge; only Bluetooth goes through Rust.
 */
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { check as checkUpdate } from '@tauri-apps/plugin-updater';
import { relaunch } from '@tauri-apps/plugin-process';
import { tauriUpdates } from './updates-tauri.ts';
import { CLOSE_CAP_MS, closeHooks } from './before-close.ts';
import { TauriBlePrinters, type TauriApi } from './ble-tauri.ts';
import { tauriPublisher, tauriRegistryCache } from './registry-native.ts';
import { KnownDevices } from './known-devices.ts';
import type { Platform } from './types.ts';
import { createWebPlatform } from './web.ts';

export const tauriApi: TauriApi = {
  invoke: (cmd, args) => invoke(cmd, args),
  listen: async (event, cb) => listen(event, (e) => cb(e.payload as never)),
};

/** True inside the Tauri webview (set by Tauri before any page script runs). */
export const isTauri = (): boolean => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export function createDesktopPlatform(version: string): Platform {
  const web = createWebPlatform(version);
  // With a close-requested listener, Tauri waits for the handler and then destroys the window itself
  // (needs core:window:allow-destroy, app/desktop/src-tauri/capabilities/default.json).
  const beforeClose = closeHooks(() => void getCurrentWindow().onCloseRequested(() => beforeClose.run(CLOSE_CAP_MS)));
  return {
    ...web,
    kind: 'desktop',
    printers: new TauriBlePrinters(tauriApi, new KnownDevices(localStorage)),
    registryCache: tauriRegistryCache(tauriApi),
    publisher: tauriPublisher(tauriApi),
    updates: tauriUpdates({ check: () => checkUpdate(), relaunch }, version, () => beforeClose.run(CLOSE_CAP_MS)),
    app: { ...web.app, version: `${version} (desktop)`, onBeforeClose: (cb) => beforeClose.add(cb) },
  };
}
