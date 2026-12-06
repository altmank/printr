import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'tools.printr.app',
  appName: 'PrintR',
  // tools/android/build.ps1 builds the web app here, not in dist/, so desktop/preview builds can't swap the bundle
  // under an APK build. Git-ignored by android/.gitignore.
  webDir: 'android/web-dist',
  android: {
    // Labels are drawn locally; nothing loads over plain http.
    allowMixedContent: false,
  },
};

export default config;
