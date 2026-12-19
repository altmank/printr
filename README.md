# PrintR

A label designer and printer app for the **REEKON P1L** Bluetooth thermal label printer. It runs on Windows (Tauri desktop app) and Android (Capacitor).

Not affiliated with REEKON. Printer protocol: `docs/protocol.md`.

## Features

- A full label designer for touch and mouse: text, shapes, lines, images, icons, QR codes and barcodes, zones and layouts.
- A template library with fill-in parameters for fast printing. You can also add your own template registries (any static host or GitHub repo; format in `docs/registry.md`) and sync them into the app.
- Label sizes 30×50, 50×80, 40×60 and custom sizes, with per-roll calibration.
- A Python driver and CLI (`python/p1l`).
- An MCP server (`app/mcp`) so AI agents can author, preview and print labels through the app.

## Tour

**Home.** Recent prints and categories, one click from printing again.

![Home](docs/screenshots/01-home.png)

**Templates.** More than 70 built-in templates in 18 categories. Each one has fill-in fields, and each one is laid out for every supported label size.

![Templates](docs/screenshots/02-templates.png)

**Quick print.** Fill in the fields, check the exact 1-bit preview, and print.

![Quick print](docs/screenshots/03-quick-print.png)

**Designer.** Text, shapes, icons, QR codes, barcodes, images and zones, with snapping, rulers in millimetres and a live inspector.

![Designer](docs/screenshots/04-designer.png)

**Components.** Reusable building blocks such as asset IDs, date stamps, flow arrows and handling marks, each with its own fields.

![Components](docs/screenshots/05-components.png)

**Settings.** How long the printer stays connected, print offset, your own roll sizes, image dithering and template sources.

![Settings](docs/screenshots/06-settings.png)

**On Android.** The same app, built for touch: recent prints up top, quick print in one tap, and a designer with a thumb-reachable bottom bar.

<table>
<tr>
<td><img src="docs/screenshots/07-phone-home.png" alt="Phone home" width="240"></td>
<td><img src="docs/screenshots/08-phone-quick-print.png" alt="Phone quick print" width="240"></td>
<td><img src="docs/screenshots/09-phone-designer.png" alt="Phone designer" width="240"></td>
</tr>
</table>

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
- **Linux (x86_64):** from the [latest release](https://github.com/altmank/printr/releases), `sudo apt install ./PrintR-<ver>-linux-amd64.deb` (Debian/Ubuntu) or run the `.AppImage` after `chmod +x`. Uses BlueZ; no pairing. Uninstall: `sudo apt remove print-r`.
- **Android:** install the `.apk` from the [latest release](https://github.com/altmank/printr/releases).
- **UI dev in a browser:** `pnpm --dir app/web dev` (mock printer, cannot print). Tests: `pnpm --dir app/core test`.
- **Python:** `cd python && python -m p1l --text "Hello"` (needs bleak).

## Licence

MIT (see `LICENSE`). Bundled fonts and icons keep their own licences (OFL, ISC, Apache-2.0); see `library/LICENSES.md` and the font folders.
