# Desktop app: install, dev and checks

PrintR on Windows is an installed app. The NSIS installer from `tools/release/release.ps1` installs per user (no admin)
and adds Start-menu and desktop shortcuts. There is no launcher script in the repo root.

| Need | Command |
|---|---|
| Run from source with hot reload | `pnpm -C app/desktop dev` (Vite on :5173 plus the app against it) |
| Build and start the exe (no installer) | `pwsh tools/desktop/start-app.ps1` (`-Rebuild`, `-NoLaunch`); builds only when sources are newer |
| Installer + Android APK for a release | `pwsh tools/release/release.ps1 -Version x.y.z` → `out/release/<ver>/` (see `tools/release/README.md`) |
| UI smoke check | `node tools/desktop/qa-tauri.mjs` → `design/qa/tauri/<stamp>/` (home, settings, opened label, native BLE ready, 0 console errors) |
| Write-schedule regression (no label) | `pwsh tools/desktop/trace-gate/gate.ps1` (dry exe vs the real Python print) |

`app/desktop/README.md` covers how native BLE works inside the app.

A plain browser still runs Vite dev and Playwright QA, with the dev mock printer (`?mockPrinter=1`). It cannot print.
