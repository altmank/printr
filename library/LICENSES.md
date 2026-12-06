# Library licences

The built-in library ships **no image assets**. Every graphic is either drawn by the renderer from shapes, or is an
icon referenced by Iconify id (`set:name`) and resolved by `app/core`.

| What | Source | Licence |
|---|---|---|
| Templates, components, layouts, previews in `library/` | Written for PrintR | Same as this repo |
| Icons `lucide:*` | Lucide (lucide.dev) | ISC |
| Icons `mdi:*` | Material Design Icons (pictogrammers.com) | Apache-2.0 |
| Fonts (inter, barlow-condensed, oswald, archivo-black, jetbrains-mono, roboto-slab, nunito) | Google Fonts, bundled by `app/core` | SIL OFL 1.1 |

All sample values (names, addresses, phone numbers, SKUs) are invented. Phone numbers use the UK drama range
(07700 900xxx), and email domains use `.example`.

If you add an image under `library/assets/`, list it in `index.json` `assets[]` with `license` and `source`, and use
permissive licences only: CC0, CC-BY, MIT, ISC, Apache-2.0, OFL.
