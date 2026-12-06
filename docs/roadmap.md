# Roadmap

Status as of 2026-12-05. Target: **v0.1.0**, the first public release.

## How it fits together
Every client renders a template to a **384-dot-wide 1-bit bitmap**, encodes it (`docs/protocol.md`) and sends it over BLE. Only the encoder and the transport know about the printer.

```
template.json + field values ─► app/core render ─► 1-bit bitmap ─► encoder ─► BLE (ae01)
```

## Done
- **Protocol and Python driver** (`python/p1l`): encode, render text and images, BLE send.
- **Shared core** (`app/core`): template schema v1.1, layout, renderer, encoder, printer queue, registry sync.
- **Designer and library app** (`app/web`): designer, template library with fill-in fields, quick print.
- **Desktop app** (`app/desktop`): Tauri 2 with native BLE. Printing verified on paper.
- **Android app** (`app/web/android`): Capacitor build with BLE.
- **Label sizes**: 30×50 (verified), 50×80, 40×60 and custom sizes, with per-roll calibration. Optional "Keep printer connected".
- **Template library**: 71 built-in templates (`library/`), plus the public [printr-templates](https://github.com/altmank/printr-templates) registry that the apps sync (`docs/registry.md`).
- **Agent API**: MCP server (`app/mcp`) to author, preview, save, publish and print through the app (`docs/agent-api.md`).

## In progress (v0.1.0)
- Designer bug fixes and polish.
- Release automation: `tools/release/release.ps1` works; the GitHub Actions workflow (`.github/workflows/release.yml`) is being finished.
- "Publish to library" in the app UI (send a label to the public registry as a PR).

## Next
- Print-test 50×80 and 40×60 stock and confirm their dot mapping.
- Verify printing on paper from Android.
- Decode the printer's status bytes (busy, battery).
- CSV or batch printing.
