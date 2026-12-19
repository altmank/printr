# @p1l/core API

Import from `@p1l/core` (browser-safe). Node-only helpers come from `@p1l/core/node`. The types are the docs. This page is the map.
✅ = works now; ⏳ = typed, and throws `NotImplementedError` until its milestone.

| Area | Exports | State |
|---|---|---|
| Schema | `Template`, `Component`, `Layout`, `LibraryIndex`, `Element` (+ every element/field type and its zod schema), `MEDIA_SIZES`, `resolveMedia(spec, appSizes?)` / `mediaInfo()` (→ `MediaInfo {key, label, width, height, widthMm, lengthMm, gapMm, orientation, headDots, rows, verified, custom}`), `customMedia(widthMm, lengthMm, opts)` | ✅ |
| Validate | `parseTemplate(jsonOrObj, opts?)`, `validateTemplate(t, opts?)`, `parseComponent`, `parseLayout`, `parseLibraryIndex`, `effectiveZones` → `{ ok, value, issues: Issue[] }`. `opts`: `getLayout`, `getComponent`, `fonts` | ✅ |
| Fields | `resolveFields(fields, values, { now, copyIndex, copies })` → `{ values, missing, issues, interpolate(str), isVisible(cond) }`; `parsePlaceholders` (segments `text`/`ref`/`expr`), `placeholderNames` (ids incl. inside `{=…}` and nested args), `formatDate`, `parseDate`, `addToDate` | ✅ |
| Layout | `layout(template, values, { resolve, getLayout, getComponent, measureText, includeHidden, media, mediaSizes })` → `{ media, safe, zones, elements: LaidOutElement[], fields, issues }`. `media` lays the template out on another size. `resolveZoneBox(zone, frame)`. Each element has `id`, `box`, `rotation`, `ancestors`, `owner` (component instance), `content`, `visible`, `path`. Use it for hit-testing and the layers panel. | ✅ (estimates text size unless `measureText` is passed; `render` passes a real one) |
| Render | `render(template, values, { canvasFactory, assets, mode, scale, smooth, … })` → `{ canvas, bitmap, layout, text, issues, stickRisk }` (`stickRisk`: `{ bands: [{ y0, y1 }] }`, wide black bands (≥8 rows, each ≥80% black across a span that starts and ends black and is wider than 55% of the label width, 212+ of 384 dots, wherever it sits) that may make vinyl labels stick; detection only, the print is unchanged; also `stickRisk(bitmap)`) (`issues`: elements that could not be drawn: QR/barcode data, images or icons that failed to load; path = layout path) (`text`: `Map<id, TextReport>` = `{ size, lines, ink: Box|null, overflow, truncated, brokenWords, clipped }`, from the print pass; `ink` is real drawn ink, clipped, in the element's unrotated frame like `box`). `scale`: whole numbers for dot previews; any 0.1–32 with `smooth` (canvas = round(size × scale)); layout and bitmap are the same at every scale. `drawBitmap(ctx, bitmap, scale)`; `browserCanvasFactory()` | ✅ |
| Dither | `toBitmap1(rgba, w, h, { dither, threshold, brightness, contrast, invert })`, `toLuma`, `lumaToBitmap1`, `bayerThreshold`; `Bitmap1` + `createBitmap1/getDot/setDot` | ✅ |
| Fonts | `listFonts()`, `fontInfo(id)`, `nearestWeight`, `DEFAULT_FONT`. Text falls back per character to Inter, then Noto Emoji / Noto Sans Symbols 2 / Noto Sans Symbols (internal, not in `listFonts()`), never to system fonts; characters none has print as `□` (`src/fonts/fallback.ts`). `render()` loads a fallback font only when some text needs it. After changing a font file run `pnpm gen:coverage` | ✅ |
| Icons | `listIconSets()`, `searchIcons(q, { sets, limit })`, `getIconSvg(id, { strokeWidth })` | ✅ |
| Encode | `encodeJob(bitmap)` → 3 packets (byte-identical to Python), `parseStatus(bytes)` | ✅ |
| Transport | `Transport` interface, `P1L_BLE` UUIDs, `TracingTransport` + `writeSchedule` / `compareSchedule` / `PYTHON_ENVELOPE` to check any transport against the reference write schedule (docs/protocol.md) | ✅ printed via python/p1l and the Tauri app (`pwsh tools/desktop/trace-gate/gate.ps1` runs the real `Printer` → `TauriBleTransport` → Rust dry and checks the trace against the reference schedule) |
| Printer | `new Printer(transport, { noStatusGapMs, timeoutMs })`: `print(bitmap, { onProgress, signal })` waits until the printer is done, FIFO queue, `PrinterError { code }` | ✅ printed on paper from the desktop app |
| Registry | `syncRegistry(sources, { cache, fetch, signal })` / `loadCachedRegistry(sources, { cache })` → `RegistryLibrary` (merged `getTemplate`/`getComponent`/`getLayout`, `entries`, `categories`, `assets(source)`, `readFile`, `thumbnail`, per-source `sources[]` status + rejections). `RegistryCache` (bytes by key; `memoryCache()`), `DEFAULT_REGISTRY_URL`. Publishing: `preparePublish(template, { meta })`, `publishIssues`, `stripForPublish`, `checkRegistryFile`, `checkBinaryFile`. CLI `pnpm registry build <dir>`. Spec: docs/registry.md | ✅ |

Print flow:
```ts
const { bitmap } = await render(template, values, { canvasFactory: browserCanvasFactory(), mode: 'print' });
const transport: Transport = createTransport(); // a platform transport, e.g. app/web's TauriBleTransport (desktop) or CapacitorBleTransport (Android)
await transport.connect();
await new Printer(transport).print(bitmap, { onProgress: (p) => console.log(p.phase, p.sent, p.total) });
```

## Printing a custom / narrow label
```ts
const { bitmap } = await render(t, values, { media: { widthMm: 40, lengthMm: 60 }, ... }); // 320×480
const head = toHeadBitmap(bitmap, resolveMedia({ widthMm: 40, lengthMm: 60 })!, { offset: roll.offset }); // 384×480
await printer.print(head);
```
Use `toHeadBitmap` for every size: it's a no-op placement for 384-wide portrait media, and it turns landscape designs.

## Node: helpers, library loading, CLI

`@p1l/core/node`: `nodeCanvasFactory()`, `nodeFontResolver`, `fileAssetResolver(root)`, `loadLibrary(root)` → `{ layouts, components, getLayout, getComponent, problems }`, `findLibraryRoot(from)`. Importing it also installs the Node icon loader.

```ts
const lib = loadLibrary('library');
const { canvas, bitmap } = await render(template, values, {
  canvasFactory: nodeCanvasFactory(), fonts: nodeFontResolver, assets: fileAssetResolver(lib.root),
  getLayout: lib.getLayout, getComponent: lib.getComponent, mode: 'print',
});
```

CLI. Paths are relative to where you type the command:

```
pnpm --dir app/core render library/templates/storage/bin-qr.json --sample "Long values" --out bin.png
  --set field=value (repeatable)   --sample NAME   --media 40x60|50x80|WxL(mm)   --scale 4
  --print (exact 1-bit, 1 dot = 1 px)   --smooth   --library DIR (default: nearest index.json)   --now YYYY-MM-DD
```

Golden tests: `test/golden/library/` is a small library (layout, component, templates covering every element type). Each sample must match `test/golden/expected/*.png` exactly. After an intended rendering change, run `UPDATE_GOLDEN=1 pnpm test test/golden` and review the new images.
