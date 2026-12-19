# Roadmap

Status as of 2026-12-06. **v0.1.0 is released** (Windows installer with self-update, Android APK).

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
- **Release automation**: GitHub Actions builds signed Windows and Android releases from a tag; the Windows app updates itself from GitHub Releases.
- **Template library**: 71 built-in templates (`library/`), plus any registries the user adds in Settings, which the apps sync (none built in; `docs/registry.md`).
- **Agent API**: MCP server (`app/mcp`) to author, preview, save, publish and print through the app (`docs/agent-api.md`).

## Known issue
- On vinyl stock, the paper can stall right after printed rows that are more than about half black (full-width bars, even a thin full-width line). The built-in templates avoid such rows. See `docs/hardware.md`.

## Open gaps
- **Phone designer in portrait**: parts of the designer UI are cut off or unreachable when the phone is held upright. It only partly works in landscape. The designer needs a real portrait phone layout.

## Next
- Print-test 50×80 and 40×60 stock and confirm their dot mapping.
- Android self-update: test end to end on a device.
- Decide whether very large bold text counts as a heavy row; rework the affected templates if so.
- Decode the printer's status bytes (busy, battery).
- CSV or batch printing.
