/**
 * Platform selector: Capacitor Android and the Tauri desktop app get native BLE. A plain browser (Vite dev, Playwright
 * QA) has no printing; use the dev mock printer there.
 */
import { Capacitor } from '@capacitor/core';
import pkg from '../../package.json';
import { createAndroidPlatform } from './android.ts';
import { createDesktopPlatform, isTauri } from './desktop.ts';
import type { Platform } from './types.ts';
import { createWebPlatform } from './web.ts';

export * from './types.ts';

let platform: Platform | undefined;

export function getPlatform(): Platform {
  platform ??=
    Capacitor.getPlatform() === 'android'
      ? createAndroidPlatform(pkg.version)
      : isTauri()
        ? createDesktopPlatform(pkg.version)
        : createWebPlatform(pkg.version);
  return platform;
}
