# PrintR

A label designer and printer app for the **REEKON P1L** Bluetooth thermal label printer. It runs on Windows (Tauri desktop app) and Android (Capacitor).

Not affiliated with REEKON. Printer protocol: `docs/protocol.md`.

## Features

- A full label designer for touch and mouse: text, shapes, lines, images, icons, QR codes and barcodes, zones and layouts.
- A template library with fill-in parameters for fast printing. Templates sync from the public [printr-templates](https://github.com/altmank/printr-templates) registry.
- Label sizes 30×50, 50×80, 40×60 and custom sizes, with per-roll calibration.
- A Python driver and CLI (`python/p1l`).
- An MCP server (`app/mcp`) so AI agents can author, preview and print labels through the app.

## Layout

| Path | What |
|---|---|
| `app/core` | Template schema, renderer, printer protocol and transport (TypeScript; runs in the browser and Node) |
| `app/web` | The app UI (React + Vite) |
| `app/desktop` | Tauri 2 desktop shell with a native BLE layer (btleplug) |
| `app/web/android` | Capacitor Android project |
| `app/mcp` | MCP server for agents (`docs/agent-api.md`) |
| `library/` | Built-in templates, components and layouts |
| `python/p1l` | Python driver and CLI |
| `docs/` | Protocol, hardware, label stock, registry format |

## Run

- **Windows:** install PrintR with the setup `.exe` from the [latest release](https://github.com/altmank/printr/releases). Dev: `pnpm -C app/desktop dev` (needs Node 24, pnpm, Rust).
- **Android:** install the `.apk` from the [latest release](https://github.com/altmank/printr/releases).
- **UI dev in a browser:** `pnpm --dir app/web dev` (mock printer, cannot print). Tests: `pnpm --dir app/core test`.
- **Python:** `cd python && python -m p1l --text "Hello"` (needs bleak).

## Licence

MIT (see `LICENSE`). Bundled fonts and icons keep their own licences (OFL, ISC, Apache-2.0); see `library/LICENSES.md` and the font folders.
