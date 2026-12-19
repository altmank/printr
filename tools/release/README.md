# Releases

```
pwsh tools/release/release.ps1 -Version 0.1.0     # -SkipWindows / -SkipAndroid / -Msi / -AllowTypeErrors
```

1. Sets the version in `app/desktop/src-tauri/tauri.conf.json`, `Cargo.toml`, `app/desktop/package.json` and
   `app/web/package.json`. Android gets versionName x.y.z and versionCode major·10000 + minor·100 + patch.
2. Typechecks `app/web`; a release must pass tsc unless you pass `-AllowTypeErrors`.
3. Builds into `out/release/<ver>/` (gitignored):
   - `PrintR-<ver>-windows-x64-setup.exe`: Tauri NSIS installer. It installs per user and adds Start-menu and desktop
     shortcuts; WebView2 is fetched if missing.
   - `PrintR-<ver>-android.apk`: release build, signed and checked with `apksigner verify`.
   - `SHA256SUMS` and `NOTES.md` (edit the notes before publishing).
   - `PrintR-<ver>-windows-x64-setup.exe.sig` and `latest.json`: the self-update manifest both apps read from
     `releases/latest/download/latest.json` (it only resolves once the release is published, not as a draft).
   - Then `tools/release/verify-release.mjs <dir> <ver>` checks the .sig against the pubkey in `tauri.conf.json`
     (minisign: key id, file, trusted comment, rejects a modified exe), and latest.json against the files. CI runs it
     before uploading; a failure stops the release.
4. Prints the `gh release create v<ver> --repo altmank/printr --target main …` command. **It publishes nothing.**

CI builds the same artifacts plus Linux (`PrintR-<ver>-linux-amd64.deb` and `PrintR-<ver>-linux-x86_64.AppImage`, each with an
updater `.sig`; latest.json keys `linux-x86_64-deb` and `linux-x86_64`), which `release.ps1` does not build: `.github/workflows/release.yml` runs on a `v*` tag push or by hand, and uses `tools/release/set-version.mjs`.

## Android signing key
- `%USERPROFILE%\.printr\release.jks` (PKCS12, alias `printr`, RSA 4096, valid 10000 days) is generated on first use.
- Password: `$env:PRINTR_KEYSTORE_PASSWORD`, else `%USERPROFILE%\.printr\keystore-password.txt` (written when the key is
  generated).
- Both stay outside the repo. **Back them up.** Android installs an update only if it carries the same signature;
  with a new key, users must uninstall first and lose their local labels.
- Signing goes through AGP's `android.injected.signing.*` properties, passed by `tools/android/build.ps1 -GradleArgs`,
  so `build.gradle` holds no secrets.
