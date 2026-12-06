# Template registry (`p1l-registry/1`)

A registry is a static folder of templates, components, layouts and assets plus one `index.json`. The apps sync
from the registries the user has added; there is no built-in or default registry, and a fresh install has none.
Anyone can host one: it works from any static host (for example a GitHub repo served from
`https://raw.githubusercontent.com/<owner>/<repo>/main/`), because it is plain HTTPS GETs.

Owner: core (format, sync, validation). The sync code is `app/core/src/registry/`.

## Layout

Same layout as `library/`. Paths are relative to the base URL and always use forward slashes.

```
registry.json                    hand-edited: { "name", "categories": [...], "licenses": { "<asset path>": "<licence>" }, "keepValues"? }
index.json                       the manifest below (generated from registry.json + the files, never hand-edited)
templates/<category>/<name>.json p1l-template/1, id "<category>/<name>"
components/<group>/<name>.json   p1l-component/1, id "<group>/<name>"
layouts/<name>.json              p1l-layout/1, id "layouts/<name>" (as in library/)
assets/<...>.svg|png             images that templates reference by library-relative path
previews/<...>.png               thumbnails (384-wide 1-bit PNG, as library/previews)
```

A registry is **self-contained**: component and layout refs, and image paths, must resolve within the registry
itself, not to the app's built-in library. Path rules: `[a-z0-9][a-z0-9._/-]*`, with no `..`, no leading `/`, and at most 200 characters. File size limits:
JSON 512 KB, assets 1 MB, previews 256 KB, `index.json` 4 MB.

## `index.json`

```jsonc
{
  "schema": "p1l-registry/1",              // format + version; a client ignores registries with a schema it doesn't know
  "name": "PrintR community templates",
  "generated": "2026-12-05T21:00:00Z",     // ISO time the index was built
  "categories": [ { "id": "kitchen", "name": "Kitchen & pantry", "icon": "lucide:chef-hat", "order": 2 } ],
  "entries": [
    {
      "kind": "template",                  // template | component | layout | asset
      "id": "kitchen/jar",                 // library id (templates/components/layouts); assets omit it
      "path": "templates/kitchen/jar.json",
      "sha256": "9f2c…",                   // hex SHA-256 of the exact file bytes: the change detector
      "bytes": 1834,
      "schema": "p1l-template/1",          // document schema (JSON entries only)
      "version": "3",                      // meta.version, copied for display; sync never relies on it
      "title": "Jar label",
      "category": "kitchen",
      "tags": ["pantry", "date"],
      "sizes": ["30x50", "50x80"],         // media keys it is designed for (media.size, or media.supports)
      "description": "Name, date made, best before.",
      "thumbnail": { "path": "previews/kitchen/jar.png", "sha256": "…", "bytes": 2210 },
      "featured": false,
      "order": 10,
      "license": "CC0-1.0"                 // default CC0-1.0; assets from elsewhere name theirs
    }
  ]
}
```

- `sha256` is the only change signal. A client downloads a file only when its hash differs from the cached copy.
- Ids are unique per kind within one registry. Across registries, the higher-priority source wins (see Sync).
- The index is **generated**, never hand-edited, by `pnpm --dir app/core registry build <dir>`. It validates every
  file (the same checks as sync, plus the publishing rules), renders every template's preview into
  `previews/<id>.png` (each text field shows its label, dates use a fixed day, so previews only change when the
  template does), deletes stale previews, hashes everything and writes `index.json` with entries sorted by path.
  `generated` is kept unless something changed, so a rebuild with no changes leaves the tree clean. Any failing file
  fails the build, and nothing is written.

## Sync (clients)

`syncRegistry(sources, { cache, fetch })` in `@p1l/core`. `sources` are the base URLs the user configured (core
ships none):

1. For each source, in priority order: fetch `index.json`. If that fails (offline, 404, bad JSON, unknown schema),
   the source is served from its cache, with status `offline` or `error`.
2. For each entry: reuse the cached file when its recorded hash matches. Otherwise download it, check its
   `sha256` and size, then validate it: JSON entries with the core validator (components first, then
   layouts, then templates, so refs resolve); assets and previews by type signature and size.
3. A file that fails is **rejected**: it's reported, and the last accepted version, if any, stays in use. Other
   files are unaffected.
4. Cached files no longer listed are pruned. The accepted state is saved only after the whole source is done, so
   an interrupted sync never leaves a half-updated source.
5. Merge: sources earlier in the list win on id collisions. The result is a library: `getTemplate`,
   `getComponent`, `getLayout`, `readAsset`, `thumbnail`, `categories`, `entries`.

`loadCachedRegistry(sources, { cache })` gives the same library from the cache alone (instant startup, offline).

Storage is pluggable: `RegistryCache { get(key), set(key, bytes), delete(key), keys(prefix) }` holding raw bytes.
UX/infra provide it (IndexedDB, Capacitor Filesystem, Tauri fs). Core ships `memoryCache()`.

## Publishing rules (shared with `registry build`)

`preparePublish(doc)` turns a user's template into a registry file, or refuses:

- **Strips filled-in values**: `samples`, and field `default`s of text, multiline, number and date fields (a date
  default of `today` is kept). Choice, boolean and counter defaults are configuration and are kept. Component
  instance `params` are part of the design and are kept, but are checked like all text (below).
- **Personal data is allowed, with dummy values**: contact templates (name, address, phone, email fields) are
  welcome. These only produce **warnings**, never errors:
  - a field whose id or label names personal data (email, phone, address, birthday, passport, iban, licence plate…);
  - an email address in the text, unless its domain is reserved for examples (`example.com/.net/.org`, `*.test`,
    `*.example`, `*.invalid`);
  - phone-number-like text, unless it uses the fictional range `555-0100`–`555-0199`.

  `qr`/`barcode` data is not scanned. Use dummy data ("Jane Doe", `jane@example.com`, `555-0123`) for anything shown.
- Then the normal validator. `registry build` applies the same checks to every file, so the repo can't drift from
  what the apps accept.
- **A user's own registry keeps values**: with `preparePublish(doc, { keepValues: true })` nothing is stripped, and
  samples and value defaults are not errors (a template "starting 2026-12-01" keeps its date). `registry build`
  applies the same when `registry.json` has `"keepValues": true`. Personal data stays a warning. Meant for registries
  that are one person's own; shared registries leave it off.

## Contributing (apps, agents, humans)

A contribution is a PR to the repo of a registry the user has configured, containing:
- the new or changed file(s): `templates/<category>/<slug>.json` (plus `components/…`, `assets/…` if new);
- their previews and the regenerated `index.json`, both produced by `registry build` (run it on the branch
  just before committing; on an index.json merge conflict, rebase and run it again).

Rules:
- **Ids**: a template's `id` is `<category>/<slug>` and must equal its path minus `templates/` and `.json`.
  `category` is one of `index.json`'s categories. Ids are unique per kind in the registry (the build fails on a
  duplicate). They are not namespaced by user; the author is in `meta`.
- **Required metadata** beyond p1l-template/1: `meta.author` (GitHub login), `meta.license` = `CC0-1.0`
  (registries are CC0; assets from elsewhere must carry a CC0-compatible licence in their index entry), and
  `meta.version` (a string, bump it on change). `created`/`updated` are optional; git history is the record.
- **Assets**: icons are Iconify ids (bundled with core, nothing to commit). Images are either a `data:` URI
  inside the template (counts toward the 512 KB JSON limit) or a registry `assets/…` path committed in the same PR.
  Library-only paths that the registry doesn't contain are rejected.
- **What publishing strips**: see the rules above (`samples` and the default values of text, multiline, number and date fields).
  App-side saved-label data (ids, favourites, source template, print history) is not part of p1l-template/1. Pass
  `preparePublish` a plain Template; unknown keys are a schema error, not silently dropped.
- Core API for both ends: `preparePublish(template) → { ok, value?, issues }` (strips, then warns about personal data and
  validates) and `checkRegistryFile(entry, bytes, { getComponent, getLayout, assets, publish }) → { ok, value?, issues }` /
  `checkBinaryFile(path, bytes, isPreview) → Issue[]` (what sync and build run).
