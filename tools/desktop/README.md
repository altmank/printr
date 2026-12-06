# Desktop app: install, dev and checks

PrintR on Windows is an installed app. The NSIS installer from `tools/release/release.ps1` installs per user (no admin)
and adds Start-menu and desktop shortcuts. There is no launcher script in the repo root.

| Need | Command |
|---|---|
| Run from source with hot reload | `pnpm -C app/desktop dev` (Vite on :5173 plus the app against it) |
| Build and start the exe (no installer) | `pwsh tools/desktop/start-app.ps1` (`-Rebuild`, `-NoLaunch`); builds only when sources are newer |
| Install current HEAD on this PC (and the phone) | `pwsh tools/desktop/desktop-update.ps1`: clean worktree → NSIS → closes the installed app gracefully → silent install over the top → relaunch; data in `%LOCALAPPDATA%\tools.printr.app` is kept. `pwsh tools/update-devices.ps1` updates this PC and the phone |
| Installer + Android APK for a release | `pwsh tools/release/release.ps1 -Version x.y.z` → `out/release/<ver>/` (see `tools/release/README.md`) |
| UI smoke check | `node tools/desktop/qa-tauri.mjs` → `design/qa/tauri/<stamp>/` (home, settings, opened label, native BLE ready, 0 console errors) |
| Write-schedule regression (no label) | `pwsh tools/desktop/trace-gate/gate.ps1` (dry exe vs the real Python print) |

`app/desktop/README.md` covers how native BLE works inside the app.

## Self-update

The app updates itself from GitHub Releases (`tauri-plugin-updater`).
1. It reads `https://github.com/<repo>/releases/latest/download/latest.json`.
2. It downloads the installer and checks its minisign signature against the public key in
   `app/desktop/src-tauri/tauri.conf.json`.
3. It flushes the editor, then runs the installer in passive mode, which restarts the app.

Drafts and prereleases are never "latest".

- Signing key: `%USERPROFILE%\.printr\updater.key` plus `updater-key-password.txt`, outside the repo. CI uses the
  secrets `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.
- Every installer build needs the key; `updater-key.ps1` loads it. `--no-bundle` dev builds do not.
- If the key is lost, installed apps can no longer update.
- `tools/release/latest-json.mjs` writes `latest.json` (called by release.ps1 and CI). It holds
  `platforms.windows-x86_64` {signature, url} for Tauri, plus `android` {version, url, sha256, size} for the Android app.

A plain browser still runs Vite dev and Playwright QA, with the dev mock printer (`?mockPrinter=1`). It cannot print.
