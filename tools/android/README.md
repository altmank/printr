# Android toolchain

The Android app is `app/web` wrapped with **Capacitor 8**. This page covers what's installed, where, and how to build.

## Toolchain (verified 2026-12-05)
| Piece | Notes |
|---|---|
| JDK 21 (Temurin) | **Required.** Capacitor 8 and the BLE plugin compile with `JavaVersion.VERSION_21`. Found by `env.ps1`: `-Jdk <path>`, then `PRINTR_JDK`, `JAVA_HOME` (if 21+), then common install folders. |
| Android SDK (`ANDROID_HOME`, `ANDROID_SDK_ROOT` or `%LOCALAPPDATA%\Android\Sdk`) | platform `android-36`, build-tools 35/36, cmdline-tools, platform-tools, licences accepted |
| Gradle | wrapper 8.14.3 (AGP 8.13.0), from the Capacitor template |
| adb | platform-tools on PATH |

Capacitor 8 template: `compileSdk 36`, `targetSdk 36`, `minSdk 24`.

## Gotchas
- **A global `~/.gradle/gradle.properties` that pins `org.gradle.java.home` to an older JDK wins over the project's
  `gradle.properties`.** A plain `gradlew assembleDebug` then fails with `error: invalid source release: 21`. Pass
  `-Dorg.gradle.java.home=<JDK 21>` on the command line instead. `build.ps1` does this for you. If you change JDKs,
  run `gradlew --stop` first.
- **Why Capacitor 8, not 9:** Capacitor 9.0 (2026-11-30) is newer than our pnpm `minimumReleaseAge` allows.
  `@capacitor-community/bluetooth-le` 8.4 targets Capacitor ≥ 8. We'll move to 9 once it's old enough and the plugin
  supports it.
- Use `pnpm` / `pnpm exec cap …`, not npm.

## Build
```powershell
tools/android/build.ps1            # web build -> cap sync -> assembleDebug -> prints APK path
tools/android/build.ps1 -Install   # ...then adb install -r to the phone and launch it
```
Manual equivalent (from `app/web`):
```powershell
pnpm build
pnpm exec cap sync android
cd android; ./gradlew.bat assembleDebug "-Dorg.gradle.java.home=<JDK 21>"
adb install -r app/build/outputs/apk/debug/app-debug.apk
```
Signed release builds: `tools/release/README.md`.

## Icons and splash (one-command swap)
`cd app/web; node ../../tools/android/icons.mjs` redraws every launcher icon and splash from `app/web/public/brand/`:
- `icon.svg` → legacy `ic_launcher.png`; `icon-fullbleed.svg` → `ic_launcher_round.png` (circle clip)
- `icon-foreground.svg`, `icon-background.svg`, `icon-monochrome.svg` → adaptive layers (108 dp, mdpi…xxxhdpi), plus the Android 13 themed icon
- `splash-2732.png` / `splash-dark-2732.png` → every `drawable*/splash.png` (centre-cropped), plus `-night` copies; `values(-night)/splash.xml` set the Android 12+ splash colour (#f6f4ef / #141311)
To change the art, replace those files (same names) and rerun. Then run `build.ps1 -Install`. It uses installed Chrome via Playwright, as `scripts/brand.mjs` does.
