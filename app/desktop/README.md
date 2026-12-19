# PrintR desktop (Tauri 2)

The desktop app: the `app/web` build in a WebView2 window, with **native BLE in Rust**. Uses btleplug 0.13 →
WinRT, the same stack as python/p1l's bleak, which is the path proven to feed labels fully.

| Need | Command (from `app/desktop`) |
|---|---|
| Run from source with hot reload | `pnpm dev` (starts Vite on :5173 and the app against it) |
| Build the exe | `pnpm build:exe` → `src-tauri/target/release/printr.exe` (~3 min the first time) |
| Build the installer | `pnpm build` → `src-tauri/target/release/bundle/nsis/` |
| Build + start the exe | `pwsh tools/desktop/start-app.ps1` (installer: `tools/release/release.ps1`) |
| Build on Linux | `pnpm tauri build --bundles deb,appimage --config '{"bundle":{"createUpdaterArtifacts":false}}'` → `src-tauri/target/release/bundle/{deb,appimage}/` (the flag skips update signing, which needs the release key) |
| QA gate | `node tools/desktop/qa-tauri.mjs` → `design/qa/tauri/<stamp>/` |

Toolchain: Rust (tested with rustc 1.100), MSVC Build Tools 2022, and WebView2 (part of Windows 11).
Linux (tested on Ubuntu 26.04): Rust, and `sudo apt install libwebkit2gtk-4.1-dev build-essential file libxdo-dev libssl-dev
libayatana-appindicator3-dev librsvg2-dev libdbus-1-dev`. BLE goes through btleplug → BlueZ over D-Bus. BlueZ also lists
the printer's Classic radio (`P1L-<serial>` without "(BLE)"); `ble.rs` skips it. Don't share `node_modules`/`target` with a
Windows checkout on the same disk: build Linux from a separate copy.
NVIDIA driver: WebKitGTK's DMA-BUF renderer segfaults `WebKitWebProcess` in `libnvidia-eglcore` on every exit (Ubuntu
then shows a crash report). `main.rs` sets `WEBKIT_DISABLE_DMABUF_RENDERER=1` on Linux unless already set.
`pnpm install` here gets the Tauri CLI. The web build goes to `app/desktop/web-dist`, never the shared `app/web/dist`.

## How the pieces fit
- `src-tauri/src/ble.rs` holds the commands `ble_availability`, `ble_scan_start/stop`, `ble_connect(id)`,
  `ble_write(data)`, `ble_write_job(packets, maxChunk, gapMs, disconnectAfterMs)`, `ble_disconnect` and
  `ble_trace(reset)`.
  - It emits the events `ble://found`, `ble://scan-done`, `ble://notify` (ae02 bytes) and `ble://disconnected`.
  - Errors are `"<PlatformErrorCode>: detail"` strings.
- `app/web/src/platform/ble-tauri.ts` implements core's `Transport` (`TauriBleTransport`) and the scan/known-devices
  side (`TauriBlePrinters`). `desktop.ts` builds the platform, and `getPlatform()` picks it when
  `__TAURI_INTERNALS__` exists (`kind: 'desktop'`).
- Writes match python/p1l/ble.py:
  - One awaited WriteWithoutResponse per chunk.
  - Core's `Printer` chunks each packet to MTU−3 (245 B at MTU 248) and waits 12 ms between chunks.
  - `ble_write_job` replays a whole schedule in Rust instead, for experiments.
- Connect by address: on Windows a printer used before is reached straight from its address, with no scan.
  The last printer is remembered in localStorage.
- Every write, status frame, connect and disconnect is traced in core's TraceEvent shape, ms from the first event.
  Diff it against `app/core/test/printer/fixtures/python-p1lok-real.trace.json` with the `trace-compare` test.
- Write-schedule regression gate (no label used): `pwsh tools/desktop/trace-gate/gate.ps1`. It runs the dry exe, the real
  core Printer → TauriBleTransport → Rust, and core's trace-compare against the Python reference print. Both traces pass (send ~138 ms vs 131).
- Set `PRINTR_BLE_DRY=1` for a run with no radio. A fake printer "P1L-DRY(BLE)" appears, its MTU is 248, and writes
  take 2 ms and are traced but never sent. Use it for schedule checks without using a label.
- Debug the webview over CDP: set `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9444`.
- CSP (`tauri.conf.json`) allows `ws://localhost:47878` and `ws://127.0.0.1:47878` (agent bridge, `docs/agent-api.md`) and https to raw.githubusercontent.com and api.github.com (template registry).
