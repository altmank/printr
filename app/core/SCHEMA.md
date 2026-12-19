# P1L template format, v1

The label format for the P1L label system. Four document kinds, each a JSON file:

| Kind | `schema` value | JSON Schema |
|---|---|---|
| Template (a label) | `p1l-template/1` | [`schema/p1l-template-1.schema.json`](schema/p1l-template-1.schema.json) |
| Component (reusable block) | `p1l-component/1` | [`schema/p1l-component-1.schema.json`](schema/p1l-component-1.schema.json) |
| Layout preset (named zones) | `p1l-layout/1` | [`schema/p1l-layout-1.schema.json`](schema/p1l-layout-1.schema.json) |
| Library index | `p1l-library/1` | [`schema/p1l-library-1.schema.json`](schema/p1l-library-1.schema.json) |

The source of truth is the zod schemas in `src/schema/`. The JSON Schema files are generated from them (`pnpm gen:schema`), and a test fails if they go stale. To validate in code, use `parseTemplate(json)`. It returns `{ ok, value, issues[] }` with paths such as `elements[3].fill`. Errors block; warnings (an unknown placeholder, an unbundled font) don't.

**Stability.** v1 is frozen. From here on, changes are additive only: new optional keys or new enum values. Anything else needs a new major version, `p1l-template/2`.

## Units and coordinates

- Everything is in **dots**. The printer has 8 dots per mm and a 384-dot head. `(0,0)` is the top-left corner of the label as it reads. x goes right and y goes down.
- **Media** (`media`): either a size key, or an explicit mm size (v1.1, additive).

  | key | label stock | canvas (w×h dots) | head position |
  |---|---|---|---|
  | `30x50` | 50 mm across × 30 mm long | 384 × 240 | full head (verified) |
  | `50x80` | 50 mm across × 80 mm long | 384 × 624 | full head (not printed yet) |
  | `40x60` | 40 mm across × 60 mm long (third-party rolls) | 320 × 480 | centred, dots 32–351 + calibration |

  ```jsonc
  "media": { "size": "30x50" }                                        // preset key (or one configured in the app)
  "media": { "widthMm": 40, "lengthMm": 60, "gapMm": 2 }              // explicit size: canvas = mm × 8, ≤ 384 wide
  "media": { "size": "40x60", "orientation": "landscape" }            // design turned 90° onto the stock: 480 × 320
  "media": { "size": "30x50", "supports": ["40x60", "50x80"] }        // also lays out well on these ("any" = all)
  ```
  - Treat keys as names (REEKON's `30x50` is 30 mm long, while `40x60` is 40 mm across). Geometry comes from `widthMm` (across the head) and `lengthMm` (along the feed); `resolveMedia()` returns both plus `width`/`height` in dots.
  - The canvas is the label itself. A narrow label's canvas is narrower than the head, and `toHeadBitmap()` places it on the head at print time (centred, plus a per-roll calibration offset `{x, y}` in dots from app settings, not from the template).
  - `margin`: the safe area inset, default 8 dots (1 mm). `layout()` returns it as `safe`.
  - **Other sizes.** `layout(t, values, { media })` / `render(…, { media })` lay a template out on another size. Zones that use `right`/`bottom`/`%` adapt. **Absolute coordinates never scale or move**: an element at `x: 300` stays at 300 and can fall off a narrower canvas. Use zones for anything listed in `supports`. Unless the requested media sets `orientation`, the stock is turned to the orientation whose canvas aspect is closest to the template's own (`orientFor`): a 30x50 design (384×240) goes onto 40x60 landscape (480×320), a 50x80 design onto 40x60 portrait. So `supports: ["40x60"]` means 40x60 at its natural orientation.
- Rotation is in degrees, clockwise, about the centre of the box.
- Unknown keys are **errors**, so typos get caught. Every key is optional unless marked *required*. The renderer fills in defaults, so authored files stay small.

## Template

```jsonc
{
  "$schema": "../../app/core/schema/p1l-template-1.schema.json", // optional, gives editor autocomplete
  "schema": "p1l-template/1",          // required
  "id": "kitchen/pantry-jar",          // required, library id: lower-case words separated by /
  "name": "Pantry jar",                // required
  "description": "…", "tags": ["…"], "category": "kitchen",
  "meta": { "version": "1.0.0", "author": "…", "license": "CC0-1.0" },
  "media": { "size": "30x50", "margin": 8 },   // required: size key or widthMm+lengthMm. margin: safe area (dots)
  "layout": "layouts/header-body",     // optional layout preset, gives named zones
  "fields": [ … ],                     // what the user fills in
  "zones": [ … ],                      // own zones, or overrides of the preset's zones (same id)
  "defaults": { "font": "inter", "weight": 700, "size": 32, "stroke": 2, "strokeStyle": "solid", "color": "black" },
  "elements": [ … ],                   // required. draw order: first is at the back
  "samples": [ { "name": "Long name", "values": { "name": "Extra virgin olive oil" } } ]
}
```

`samples` are named sets of values for previews, thumbnails and tests. Every template should have one with long values.

## Fields

Fields are what the user types when printing. Elements refer to them with `{fieldId}` placeholders (see below).

```jsonc
{ "id": "name", "label": "Name", "type": "text", "default": "Rice", "required": true,
  "placeholder": "e.g. Basmati", "help": "Shown under the input", "maxLength": 24,
  "group": "Main", "order": 1 }
```

| type | extra keys | value |
|---|---|---|
| `text` | `maxLength`, `placeholder` | string |
| `multiline` | `maxLength`, `maxLines`, `placeholder` | string with `\n` |
| `number` | `min`, `max`, `step`, `unit` (form only) | number |
| `date` | `default`: `"today"` or `YYYY-MM-DD`; `format` (display, default `D MMM YYYY`) | date |
| `choice` | `options`: `["A","B"]` or `[{"value":"a","label":"A"}]`; `allowCustom`; `maxLength` (custom values) | string |
| `counter` | `start` (1), `step` (1), `pad` (zero-pad width), `prefix` / `suffix` (`WS-` → `WS-00042`) | advances per copy |
| `boolean` | — | true/false. Prints "Yes" or "" unless formatted with `if:`. Text input (e.g. a component param `"{flag}"`) is true unless `""`, `false`, `0`, `no`, `off` |

The field ids `today`, `now`, `time`, `copy` and `copies` are reserved (they are built-ins).

**Empty vs absent.** A value that is not given at all uses `default`. A value given as `""` stays empty for every type, so an optional number or date can be left blank (and its `pre:`/`suf:`/`visibleIf` treat it as empty). A required field left `""` is reported missing. Counters are the exception: `""` restarts them at `start`.

## Placeholders

These work in any `text`, a `qr`/`barcode` `data`, an `image` `src`, and component `params`.

- `{name}`: the field's value. Unknown names are left as written and the validator warns.
- `{=dose * 2}`: a number computed from fields (see [Computed values](#computed-values)).
- `{{` and `}}`: literal braces.
- Formatters are chained with `|`. Their argument comes after the first `:`. Write `\|` for a literal pipe in an argument.
- An argument may contain `{field}` refs (no formatters inside), filled in before the formatter runs: `{packed|add:{months}m|D MMM YY}`.

| formatter | effect | example → result |
|---|---|---|
| `upper` `lower` `title` `trim` | case / whitespace | `{name\|title}` → `Olive Oil` |
| `truncate:N` | cut to N chars with `…` | |
| `map:k=text;k2=text2;*=other` | text for the value's key (exact, then ignoring case; empty key = empty value; `*` = no match). No match and no `*` keeps the value. Works for icons: `{what\|map:cables=lucide:cable;pipes=mdi:pipe}`. No `;` inside texts. | `{what\|map:cables=CABLES IN WALL;pipes=PIPES IN WALL}` |
| `plural:one:many` | `one` when the number is ±1, else `many`. `#` becomes the number. | `{days\|plural:# day:# days}` → `3 days` |
| `pad:N` | zero-pad numbers | `{qty\|pad:4}` → `0012` |
| `fixed:N` | N decimals | `{w\|fixed:1}` → `2.5` |
| `money:$` | thousands separators, 2 decimals, symbol | `$1,234.50` |
| `pct:REF` | percent change from REF to the value, signed (`pct:REF:1` for decimals); empty if either is empty | `{price\|pct:{was}}` → `−30%` |
| `date:PATTERN` | format a date (see below) | `{packed\|date:DD/MM/YY}` |
| *PATTERN* | a bare date pattern works too | `{today\|MMM YYYY}` |
| `add:30d` | date math: `d` `w` `m` `y` `h`, may be negative. Month adds clamp (31 Jan + 1m = 28 Feb) | `{today\|add:6m\|date:MMM YY}` |
| `or:TEXT` | fallback when empty | `{note\|or:—}` |
| `pre:TEXT` / `suf:TEXT` | add text only when non-empty | `{lot\|pre:Lot }` |
| `if:YES:NO` | for booleans or any value: non-empty → YES, else NO | `{organic\|if:ORGANIC}` |

Built-ins: `{today}` (date), `{now}` (date+time), `{time}` (`HH:mm`), `{copy}` (1-based copy number), `{copies}`.

Date patterns use Day.js tokens: `YYYY YY MMMM MMM MM M DD D Do dddd ddd HH H hh h mm ss A a`. Put literal text in brackets: `[Best before] D MMM`.

### Computed values

`{=EXPR}` computes a number from fields and works anywhere `{field}` does, formatters included:
`{=dose / 100 / bac * mg1 * 1000|fixed:0|suf: mcg}`.

- `EXPR` uses numbers (`2`, `0.5`), field ids, `+ - * /`, parentheses and unary minus. `*` and `/` bind tighter than `+` and `-`.
  Ids may contain `-`, so write `a - b` with spaces to subtract.
- Field values count by their leading number: `5`, `2.5`, `5 mg` and `1,5` (decimal comma) all work. `{copy}` and `{copies}` work too.
- Without a formatter the result has at most 2 decimals, trailing zeros trimmed (`0.25`, `250`). `fixed`, `money`, `pct` and `if` see the exact number; other formatters see that text.
- If a field it uses is empty or not a number, or it divides by zero, the value is **empty**: `or:` gives its fallback, `pre:`/`suf:` add nothing, and a text element with `hideIfEmpty` collapses.
- A syntax error or an unknown id is a validation error (path such as `elements[2].text`) and prints the placeholder as written. Date and yes/no fields are not numbers (a warning).

Example: a vial of 5 mg in 2 mL of water, dose 10 units on a U-100 syringe (100 units = 1 mL):
`{=dose / 100 / bac * mg1 * 1000|fixed:0|suf: mcg}` → `250 mcg`.

## Zones

Zones are named rectangles. An element with `"zone": "body"` fills the zone's content box (the zone minus its `padding`). If the element also has `w`/`h`, it is placed at `anchor` inside the zone instead (default `center`). In that case `x`/`y` act as offsets.

```jsonc
{ "id": "body", "name": "Body", "x": 8, "y": 64, "w": 368, "h": 168, "padding": [4, 8],
  "stack": { "direction": "column", "gap": 6, "align": "stretch", "justify": "start" } }
```

- **Adaptive zones.** Each axis takes any two of start, size and end inset: `x`/`w`/`right` and `y`/`h`/`bottom`. Each value is dots or a percentage of the canvas (`"50%"`; inside a component, a percentage of the component). `{ "id": "body", "x": 12, "y": 68, "right": 12, "bottom": 48 }` stretches with the label, so one layout serves every size.
- `padding` (and every `Insets`): `n`, `[vertical, horizontal]`, or `[top, right, bottom, left]`.
- **Stacks.** If a zone (or a group) has a `stack`, its elements flow in list order. Each takes its explicit `h` (column) or `w` (row), else its natural size (measured text, component size), and `grow` shares out the leftover space. When an element is hidden by `visibleIf` (`field`, `!field`, `field=VALUE`, `field!=VALUE`, numeric `field<N` `field<=N` `field>N` `field>=N`, joined with `&` = all and `|` = any, where `&` binds tighter; e.g. `!a&!b` = all marks off), or is text that resolves to empty (unless `hideIfEmpty: false`), it **collapses**: it takes no space and no gap. `align`: `start | center | end | stretch` (cross axis). `justify`: `start | center | end | space-between | space-evenly`.
- With `layout`, the template's `zones` entries that share an id with a preset zone override only the keys they set (e.g. `{ "id": "header", "h": 80 }`). New ids add zones, and those need two values per axis.

## Elements

Common keys on every element:

| key | meaning |
|---|---|
| `id` *(required)* | unique in the template (groups included). Letters, digits, `_` and `-`, starting with a letter. |
| `type` *(required)* | one of the kinds below |
| `name` | label shown in the editor's layers panel |
| `locked`, `hidden` | editor flags. Hidden elements aren't drawn. |
| `visibleIf` | Draw only when true: `field` (non-empty), `!field` (empty), `field=V` / `field!=V` (exact text), `field>=3` (also `<` `<=` `>`; numbers only, empty or non-numeric is false). Join with `&` (all) and `\|` (any); `&` binds tighter |
| `x` `y` `w` `h` | box in dots, relative to the label (or the enclosing group). Not on `line`. |
| `zone` `anchor` | place into a zone (see above). Inside groups, `zone` is ignored. |
| `rotation` | degrees clockwise about the box centre |
| `grow` | share of leftover space in a stack |

Anything that isn't a line, group or component needs `w` and `h`, or a `zone`.

Shared value types:

- **Fill**: `none`, `black`, `white`, `gray5` … `gray95` (percent ink, drawn as a crisp ordered dot pattern, not dithered noise), `hatch` (45°), `hatch-reverse` (−45°), `crosshatch`, `dots`, `stripes-h`, `stripes-v`, `checker`, or a tuned pattern `{ "pattern": "hatch" | "crosshatch" | "dots" | "stripes" | "checker", "width": 2, "gap": 6, "angle": 45 }`.
- **Stroke** (rect, ellipse, line, shape): `stroke` (width in dots, 0 = none), `strokeStyle` (`solid | dashed | dotted | double | dash-dot` or a dash array in dots like `[12, 4]`), `strokeColor` (`black | white`), `strokeGap` (spacing for `double`). Strokes snap to whole dots.
- **Radius**: a number, `"pill"` (half the short side), or `[tl, tr, br, bl]`.
- **Color**: `black | white`. White on a black fill is how reversed text works.

### `text`

```jsonc
{ "id": "title", "type": "text", "zone": "header", "text": "{name|upper}",
  "font": "inter", "size": 48, "weight": 800, "italic": false, "underline": false, "strike": false,
  "align": "center", "valign": "middle", "fit": "shrink", "wrap": true, "minSize": 18, "maxSize": 96,
  "maxLines": 2, "ellipsis": true, "lineHeight": 1.1, "letterSpacing": 0, "transform": "none",
  "textBox": "cap", "color": "black", "invert": false, "radius": 0, "padding": 0,
  "markup": false, "hideIfEmpty": true }
```

- `fit`: `none` (use `size`), `shrink` (down from `size` until it fits), `grow` (up from `size`), or `fill` (largest that fits). `minSize`/`maxSize` bound it. With `wrap`, a size only counts as fitting if no word had to be split. If no size manages that, the largest size that fits with long words split between letters is used.
- Print: text ink is thresholded on its own at 31 % coverage (`TEXT_INK_THRESHOLD` = 80/255) instead of the canvas-wide 50 %, so the hairlines of small regular-weight text survive. 10 dots (1.25 mm) is the smallest comfortable size, and 8 dots loses detail. The default preview shows this same 1-bit image.
- Characters the font lacks: drawn from Inter (Latin such as ℃), then the bundled fallback fonts Noto Emoji (monochrome emoji, incl. skin tones, ZWJ sequences and flags), Noto Sans Symbols 2 (✓ ★ □, dingbats, shapes) and Noto Sans Symbols (① ⌘, technical). Never from a system font, so text prints the same on every machine. A character none of them has (CJK, for example) prints as `□`, an invisible one (default-ignorable, such as U+2060) is dropped, U+FE0E/U+FE0F are ignored and text is NFC-normalized.
- Overflow: when nothing fits even at `minSize`, the text is cut to `maxLines` and to the whole lines that fit the box height (the last one ends in `…` with `ellipsis`), and is clipped to the box. Lines are never sliced through. A line wider than the box starts at its left edge whatever `align` says, so the start stays readable. Control characters are dropped and tabs become spaces. `render()` reports each text element's size, ink bounds and overflow flags in `RenderResult.text`.
- `fitGroup: "name"`: texts with the same name print at one size, the smallest any of them fits at (e.g. HALL / LANDING / PORCH columns with `fit: "fill"`). Empty and hidden members don't count; groups are scoped to the template or one component instance. Layout (stack measuring) is unaffected.
- `textBox: "cap"` (default) centres the cap height optically, so all-caps sit visually centred. `"em"` uses the full ascent-to-descent box.
- `invert: true` draws white text on a black box, with `radius` and `padding`.
- `markup: true` turns on `**bold**` spans.
- `weight`: 100–900, or a name such as `bold` or `black`. Each font has its own weights, and others snap to the nearest.

### `rect`, `ellipse`

Keys: `fill`, the stroke keys, `radius` (rect only), `sides` (rect only: draw the border on only some sides, e.g. `["bottom"]`), and `fit` (ellipse only: `stretch` fills the box (default); `contain` draws a circle of the shorter side, placed by `anchor`, so it stays round when a component stretches).

### `line`

```jsonc
{ "id": "rule", "type": "line", "x1": 8, "y1": 120, "x2": 376, "y2": 120, "stroke": 3, "strokeStyle": "dashed",
  "cap": "butt", "arrowStart": "none", "arrowEnd": "triangle", "arrowSize": 12 }
```

Endpoints are absolute (or relative to the enclosing group). With `zone`, they are relative to the zone's content box. Arrowheads: `none | arrow | open | triangle | dot | bar`.

### `shape`

Preset shapes fitted to the box: `triangle diamond pentagon hexagon octagon star chevron arrow warning parallelogram trapezoid flag checkbox polygon`. Keys: `fill`, the stroke keys, `radius` (rounded corners), `vertices` (polygon/star point count), `innerRadius` (star, 0.05–0.95), `headRatio`/`shaftRatio` (arrow), `checked` (checkbox), and `points` (custom polygon, `[[x,y],…]` relative to the box). Use `rotation` to point a shape another way.

### `image`

`src` is a library-relative path (`assets/logo.svg`) or a data URI. SVG stays vector until it is rasterised at print resolution. Keys: `fit` (`contain | cover | stretch`), `crop` (fractions `{x,y,w,h}`), `dither` (`threshold | floyd-steinberg | atkinson | ordered`, default `threshold` for SVG/line art, `atkinson` for photos), `threshold` (0–255), `brightness`/`contrast` (−100…100), `invert`.

### `icon`

`"icon": "lucide:wrench"`, as `set:name`, or a placeholder such as `"{icon}"` (e.g. a choice field whose options are icon ids). Bundled sets: `lucide` and `tabler` (stroke icons: `strokeWidth` overrides the line weight) and `mdi` (filled). Other keys: `color`, `invert` (white icon on a black box), `radius`, `padding`. Find icons with `searchIcons()` in code.

### `qr`

`data` (placeholders OK), `ecc` (`L M Q H`, default `M`), `module` (dots per module, an integer: with `module` the code is exactly that size and anchored in its box; without it, the largest integer module that fits is used), `quietZone` (modules, 0–4, default 1), `invert`.

### `barcode`

`format`: `code128 | ean13 | upca | code39 | datamatrix`. Other keys: `data`, `module` (narrow bar in dots, integer), `showText`, `textFont`, `textSize`, `quietZone` (modules). The bars are always whole dots.

### `group`

```jsonc
{ "id": "row", "type": "group", "x": 8, "y": 180, "w": 368, "h": 48,
  "stack": { "direction": "row", "gap": 8, "align": "center" }, "padding": 0,
  "children": [ … ] }
```

Children are positioned relative to the group. A group without `w`/`h` is the size of its children. `rotation` on a group rotates everything in it.

### `component` (instance)

```jsonc
{ "id": "hdr", "type": "component", "ref": "bands/title", "zone": "header", "params": { "title": "{name|upper}" } }
```

`ref` is a component id from the library. `params` set the component's params, and they may use the template's placeholders. Without `w`/`h` the instance takes the component's natural `size`. Inside, element ids show up as `hdr/<childId>`. The editor treats the instance as a single element.

## Component

```jsonc
{
  "schema": "p1l-component/1", "id": "bands/title", "name": "Title band",
  "size": { "w": 384, "h": 56 }, "minSize": { "w": 120, "h": 40 }, "stretch": "x",
  "params": [ { "id": "title", "label": "Title", "type": "text", "default": "TITLE" } ],
  "zones": [ … ], "defaults": { … },
  "elements": [ … ],                 // coordinates are relative to the component's box
  "samples": [ … ]
}
```

`params` use the same shape as template fields. `stretch`: `none` (fixed size, anchored in the instance box), `x`, `y` or `both`. When stretched, absolute coordinates scale and zone-placed elements lay out again, so text stays sharp. Components can't contain other component instances (v1).

**Param refs** (components only): `size`, `stroke`, `radius` and `module` may be `"{param}"` instead of a number, e.g. `{ "type": "rect", "stroke": "{weight}", "radius": "{corner}" }` with a number param `weight`. They bind to the instance's param values at layout time (`radius` also takes `pill`). A ref to an undeclared param is an error. A value that isn't a number falls back to the element's default, with a warning. Template elements always use plain numbers (`bindParamRefs(component.elements, interpolate)` turns component elements into plain ones, e.g. for inlined previews).

## Layout preset

```jsonc
{ "schema": "p1l-layout/1", "id": "layouts/header-body", "name": "Header + body", "media": { "size": "30x50" },
  "zones": [ { "id": "header", "x": 0, "y": 0, "w": 384, "h": 64 }, { "id": "body", "x": 8, "y": 72, "w": 368, "h": 160 } ] }
```

## Library index

```jsonc
{
  "schema": "p1l-library/1", "name": "Built-in library",
  "categories": [ { "id": "kitchen", "name": "Kitchen", "icon": "lucide:chef-hat", "order": 1 } ],
  "templates":  [ { "id": "kitchen/pantry-jar", "path": "templates/kitchen/pantry-jar.json", "name": "Pantry jar",
                    "category": "kitchen", "media": "30x50", "tags": ["jar"], "featured": true, "order": 1,
                    "thumbnail": "thumbs/kitchen/pantry-jar.png" } ],
  "components": [ { "id": "bands/title", "path": "components/bands/title.json", "name": "Title band" } ],
  "layouts":    [ { "id": "layouts/header-body", "path": "layouts/header-body.json", "name": "Header + body" } ],
  "assets":     [ { "path": "assets/logos/recycle.svg", "name": "Recycle", "tags": ["eco"], "license": "CC0-1.0", "source": "…" } ]
}
```

Paths are relative to the index file. Ids are unique per kind. `assets` lists shared images, each with its licence and source, for the designer's picker.

## Fonts

Bundled, all OFL-1.1 (`listFonts()` in code):

| id | category | weights |
|---|---|---|
| `inter` (default) | sans | 400–900 |
| `barlow-condensed` | condensed | 500–800 |
| `oswald` | condensed | 400–700 |
| `archivo-black` | display | 900 |
| `jetbrains-mono` | mono | 500, 700, 800 |
| `roboto-slab` | slab | 400–800 |
| `nunito` | rounded | 400–900 |

Fallback fonts (not selectable): Noto Emoji, Noto Sans Symbols 2, Noto Sans Symbols. See `text` above.

## Full example

[`templates/examples/pipe-tag.json`](../../templates/examples/pipe-tag.json) shows zones, fields, `visibleIf`, a formatter, a QR code and samples.
