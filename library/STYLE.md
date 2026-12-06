# House style: P1L label library

Every template, component and layout in `library/` follows this file. Reasons are in `RESEARCH.md`. The canvas is
**384 × 240 dots, 1-bit, 8 dots/mm** (30×50 mm, landscape). Every unit here is **dots**.

## 1. Principles
1. **One hero.** Each label has exactly one element you read first: a word, a number, a code or a price. It takes
   40–60 % of the label height.
2. **Three levels at most.** Hero, support, meta. Never a fourth size.
3. **Structure with lines and space, not boxes everywhere.** One frame **or** one inverse band per label, rarely both.
4. **Crisp in 1-bit.** Everything lands on whole dots: positions, strokes, QR modules. No gray behind text.
5. **Real content.** Defaults read like a real label someone would print. No lorem ipsum, no "Text here".

## 2. Grid and margins
- Base unit **8** (1 mm). Half step 4 is allowed for fine adjustment. Every x, y, w and h is a multiple of 4.
- **Safe area**: inset **12** on all sides → `x 12–372, y 12–228` (360 × 216). Text, icons and codes stay inside.
- **Gutter** between zones and columns: **8**. Padding inside a frame or band: **8** (12 for a band's left text edge).
- **Half-black rows at most.** No printed row may be more than half black: ≤ 192 of 384 dots (half the width on
  any size). The P1L sticks on anything wider, even a full-width 3-dot rule (user prints, Dec 2026). So:
  - Solid bars, inverse text boxes and pills are ≤ 50 % wide: a left tab, a pill sized to its text, or a small
    inverted icon block next to a bold black title.
  - Rules are short solid accents (≤ 120, and the row's other ink counts too) or full-width **dotted** rules
    (`{ "pattern": "stripes", "width": 3, "gap": 7, "angle": 90 }`, about 40 %).
  - Wide frames are dashed (`strokeStyle: [6, 8]`, or `[3, 11]` at stroke 4). Big QR codes ≤ 240, filled icons ≤ 160.
  - Plain text is exempt for now (hero lettering is still being tested). `tools/validate.ts` renders every sample at
    every claimed size with plain text painted white and fails any row over half.
  Along the feed (y), keep black **≥ 8 from the top and bottom edges**: feed registration drifts about ±0.5 mm.
- Standard zone splits (these are the layouts in `layouts/`):

  | Split | Zones (x, y, w, h) |
  |---|---|
  | header 48 | header `12,12,360,48`; body `12,68,360,160` |
  | header + footer | header `12,12,360,48`; body `12,68,360,112`; footer `12,188,360,40` |
  | left icon | icon `12,12,96,216`; text `116,12,256,216` |
  | two columns | `12,12,176,216` and `196,12,176,216` |
  | QR right | main `12,12,224,216`; side `244,12,128,216` |
  | 2×2 grid | `12,12` `196,12` `12,124` `196,124`, each 176 × 104 |

## 3. Type
### Faces (bundled by Core; use only these)
| Role | Face | Weights we use | For |
|---|---|---|---|
| Workhorse | Inter (sans) | 600, 700, 800, 900 | Titles, names, body |
| Dense | condensed sans (Barlow/Roboto Condensed) | 600, 700 | Spec data, long names, two-column text |
| Display | Archivo Black | 400 (it is heavy) | Single-word heroes: room names, signal words, prices |
| Codes | JetBrains Mono | 600, 700 | IDs, SKUs, serials, circuit numbers, part numbers |
| Warm | slab or rounded face (if Core ships one) | 600, 700 | Pantry, garden and badge accents only |

At most **two faces per label** (mono counts as one). Never use italic below 32 px. Never use weights under 600
below 32 px.

### Scale (font size in px = dots; cap height ≈ 0.73 × size for Inter)
| Token | Size | Cap ≈ | Use |
|---|---|---|---|
| `hero` | fit, 96–160 | 70–116 | The one dominant word or number (fit: shrink, `maxSize` 160) |
| `display` | 64 | 47 | Hero when there is more content, or a two-line hero |
| `title` | 44 | 32 | Supporting line, item names, band text on tall bands |
| `body` | 32 | 23 | Secondary info, short phrases |
| `small` | 24 | 18 | Key/value values, dates, notes |
| `meta` | 18 | 13 | Kicker labels ("BEST BEFORE", "ASSET"), captions under QR. All caps, 700, tracking +6 % |
| `micro` | 15 | 11 | Absolute floor: one-word all-caps kickers only, 800 weight. Avoid. |

- Read in hand: nothing below `meta`. Read on a shelf: the hero's cap height is ≥ 40. Read across a room: the hero
  fills the label.
- **Case**: ALL CAPS for 1–3-word heroes, signal words and kickers. Mixed case for names, contents and sentences.
- **Tracking**: kickers +6 %; heroes in caps −1 % to −2 %; body 0.
- **Line height**: heroes and display 1.0–1.05; body and small 1.15–1.2.
- **Fit**: user text always has `fit: shrink` with a `minSize` from the scale (never below `small` for primary text).
  Multi-line fields use `wrap-shrink` with `maxLines`.
- **Optical centring**: centre text on cap height (Core's cap-box option) inside bands, pills and badges.
- Numbers: IDs and codes use mono. Prices and dates use the workhorse at 800.

## 4. Strokes and lines
| Token | Width | Use |
|---|---|---|
| `hair` | 2 | Dividers inside dense content, check-box outlines |
| `rule` | 3 | Standard divider under a header, key/value separators |
| `frame` | 4 | Label frames, pills, the QR panel border |
| `heavy` | 6 | Emphasis frames, arrows, warning outlines |
| `bold` | 8 | Rare: very large signal frames |

- Never 1-dot lines.
- **Dashed**: dash 8, gap 6 at `hair`/`rule`; dash 12, gap 8 at `frame`. **Dotted**: round dots of the stroke width
  on a pitch of 3 × the width. **Double**: two `hair` lines with a 3 gap (8 total), for frames only.
- **Corner radius**: 0 (technical: electrical, plumbing, asset, lab), **8** (default friendly), **16** (pantry,
  badges, gifts), `pill` for tags and chips. Inner radius = outer radius − inset.
- **Full-label frame**: outer edge at inset 8 across and 12 along the feed (zone `x 8, y 12, right 8, bottom 12`,
  stroke drawn inward). On a measured 30x50 print the bitmap overhangs the label by ~0.6 mm at the top and bottom
  (rows 0–4 and 235–239 are lost) and sits ~0.25 mm inside it at the sides, so 8/12 looks even (~1.25 mm / ~0.9 mm).
  Nothing meaningful at y < 5 or y > 234; black bands keep ≥ 8 from the top and bottom. Content inside a frame
  starts at inset 20 across and 24 along the feed. Most labels need no frame.

## 5. Inverse (white on black)
- At most **one** inverse element per label: a header band, a signal band or a pill.
- **Band heights**: 40 (`meta`/`small` text), **48** (default, `body` text), 56 (`title` text). Text cap height is
  about 50 % of the band height, optically centred, left edge at +12 (or centred).
- **Pills**: height 32–40, radius pill, padding 12 left and right, `meta` or `small` text at 800.
- **Black coverage ≤ 35 %** of the label in total. Never a solid black hero background.
- Inverse text is always ≥ `small` and ≥ 700 weight (white counters close up in 1-bit).

## 6. Icons
- Sets: `lucide:` and `tabler:` (stroke) are the default; `mdi:` (filled) for pictograms that must read solid
  (warnings, flame, snowflake, droplet). Verified names: `ICONS.md`.
- **Sizes**: 24 (inline with `small`), 32 (with `body`), **48** (with `title`, the default), 64 and 96 (icon-led
  labels), up to the full zone in the left-icon layout.
- **Stroke icons**: the rendered stroke is ≥ 3 dots, and ≥ 4 at 64 and up. `strokeWidth` is in icon units (24-unit
  grid), so the stroke in dots = `strokeWidth × size / 24`. At 48 the default 2 gives 4 dots. At 32 use 2.5
  (≈ 3.3 dots). At 64 and up use 1.5–2. Below 32, use a filled icon.
- **Alignment**: an icon next to text is 1.3–1.5 × the text's cap height and centred on the cap height, with a gap
  of 8 (12 at 64 and up).
- One icon style per label (stroke or filled). Icons never replace the word; they make it findable.

## 7. QR and barcodes
- **QR module 4 dots** (default), 3 dots minimum. Size the QR in whole modules; never scale it to an odd size.
- Quiet zone **2 modules** (the label edge counts as white space). ECC **M** by default, **L** for long URLs.
- Placement: the **right side**, top-aligned or vertically centred in the QR-right layout's side zone, with an
  optional `meta` caption below it (for example the ID, or "SCAN").
- Keep data short: IDs, or short URLs ≤ ~50 chars (version ≤ 3, ≤ 116 dots at 4-dot modules).
- Barcodes: Code128, narrow bar **3** (2 is the floor), height ≥ 48, human-readable text in mono at `small`.

## 8. Fields (the print form)
The print form is what users see most. Make it effortless.
- **ids**: `snake_case`, short, semantic and reused across templates: `title`, `subtitle`, `name`, `item`,
  `contents`, `code`, `id`, `qty`, `location`, `date`, `use_by`, `note`, `owner`, `phone`, `url`, `price`.
- **labels**: Sentence case, ≤ 20 chars, no colon, and the user's words ("Contents", "Date frozen", "Circuit no.").
- **placeholder**: an example value, not an instruction ("Basmati rice", not "Enter contents").
- **help**: only when the field isn't obvious, ≤ 60 chars ("Printed under the QR code").
- **defaults**: realistic values that demo the design well. Dates default to `today`. Serials start at 1, padded.
- **order**: the hero field first, then by visual order on the label. Optional fields last, marked not required.
- **required**: only the hero field and anything without which the label is meaningless.
- Every optional field hides cleanly (`hideIfEmpty`, or a collapsing stack). An empty field never leaves a hole or a
  stray kicker.
- Use `choice` where the answers are a known set (material, room, signal word). Use `allowCustom` when users may need
  others.
- Every template has `samples`: at least "long values" (the longest realistic input) and "minimal" (required fields
  only). Both must look deliberate.

## 9. Template metadata
- `id`: `kebab-case`, unique across the library, prefixed by nothing (`pantry-jar`, `breaker-circuit`).
- `name`: Title Case, 2–3 words ("Pantry Jar"). `description`: one sentence saying when to use it.
- `tags`: 3–6 lowercase words that users would search ("kitchen", "date", "jar", "fifo").
- `category`: one of the category ids in `index.json`.

## 10. Do / don't
| Do | Don't |
|---|---|
| One hero, big, with whitespace around it | Several competing big things |
| Bold weights, condensed for density | Light or regular weights at small sizes, italics |
| Align to the 4-dot grid and to shared edges | Eyeballed positions, 1-dot offsets between rows |
| Rules (3) and space to separate | A box around every field |
| One inverse band or pill | Several black areas, black backgrounds |
| Icons next to words | Icons alone for important meaning; decorative clip-art |
| QR on the right, whole modules, short data | Scaled QR, QR crammed into a corner without a quiet zone |
| ALL CAPS for short signals | ALL CAPS sentences |
| Kicker + value for dates and specs ("BEST BEFORE / 12 Jan") | "Best before:" inline colons everywhere |
| Test long and empty values | Designing only for the default |
| Generic hazard language (triangle, stripes) | Imitating official ANSI/ISO/OSHA sign formats or claiming compliance |

## 11. Review checklist (run on every preview at 1:1 and 4×)
- [ ] The hero reads first, at arm's length on a phone screen at 1:1.
- [ ] Nothing is outside the safe area; no row more than half black (validate.ts). No black within 8 of the top or bottom edge.
- [ ] No text below `meta`, and nothing thinner than 2 dots. No broken strokes or closed counters at 4×.
- [ ] Edges align (left edges, baselines, centres). Spacing comes from the 8 / 12 tokens.
- [ ] Black coverage ≤ 35 %.
- [ ] The "long values" sample fits without clipping. The "minimal" sample has no holes or orphan kickers.
- [ ] The QR scans from a 4× preview on screen with a phone (it has whole modules and a quiet zone).
- [ ] Fields: labels, placeholders, defaults and order follow §8.

## 12. Tall format: 50×80 (experimental)
The P1L also takes 50×80 mm stock. It is **384 × 624 dots, portrait** (49 × 78 mm printable, confirmed by Core in schema v1; the 50 mm side runs across
the head, 80 mm along the feed). Use `media: { "size": "50x80" }`. An earlier draft assumed 640; geometry made for 640 is wrong. The 30×50 catalogue stays the main one; tall templates are an extra set.

**What changes**
- **Orientation**: portrait. Design top to bottom, like a small sign or card, not a strip.
- **Safe area**: inset 12 across (x 12–372) and 12 along the feed (y 12–612): 360 × 600. Bands stay inside the inset across,
  and black stays ≥ 8 from the top and bottom edges.
- **Vertical rhythm**: stack sections with a gap of **16** between major blocks (8 inside a block). Separate them with
  `rule` (3) dividers or space, not boxes.
- **Scale**: the same tokens, plus `poster` (fit, 160–240; cap ≈ 115–175) for a sign's hero. The hero still takes
  about 25–40 % of the height. Use the extra height for **more structure**, not for bigger everything.
- **Three blocks** is the pattern: a **head** (band or hero), a **body** (detail, list, pictogram), and a **foot**
  (QR, date, owner). Never more than one inverse band.
- **QR**: modules of 6–8 dots when the QR is the point of the label (asset cards). A 29-module QR at 8 dots = 232 dots
  and scans from about 1 m away.
- **Lists** (inventory, contents): `small`/`body` rows on a pitch of 40–48, with `hair` dividers or check boxes on the
  left. Up to 10 rows.
- **Black coverage ≤ 35 %**, as before. It matters more here: big black areas on a long label print unevenly.

**Tall zone presets** (these are the layouts in `layouts/`, ids prefixed `tall-`)
| Layout | Zones (x, y, w, h) |
|---|---|
| `tall-header-body-footer` | header `12,12,360,64`; body `12,84,360,456`; footer `12,548,360,64` |
| `tall-sign` | band `12,8,360,88`; icon `12,108,360,232`; message `12,348,360,192`; footer `12,548,360,64` |
| `tall-qr-card` | top `12,12,360,232`; qr `12,252,360,288`; footer `12,548,360,64` |

## 13. Custom sizes: writing templates that adapt
Users add their own label sizes for third-party rolls (e.g. 40×60 mm). Schema v1.1 supports this with `media.supports` and
adaptive zones (`right`/`bottom` insets and `"50%"` values).

**Declaring sizes.** Each template says which sizes it is designed for: `media.size` is the native size (the one its
previews show), and `media.supports` lists the other sizes it adapts to: `["40x60", "50x80"]`, or `"any"`. Built-in keys are
`30x50` (384×240), `40x60` (320×480) and `50x80` (384×624); users may add custom `{ widthMm, lengthMm }` sizes. When it
says nothing, the template is for its native size only. Don't claim a size you haven't previewed.

**Authoring rules for adaptive templates**
- **Place by zone.** Every element uses `zone` (+ `anchor`), not absolute `x`/`y`. **Absolute coordinates never move
  or scale** on another size, so the validator errors on them when `supports` is set. Layout zones carry the geometry.
- **Zone overrides** merge key by key with the layout's zone, and `x`+`w` / `y`+`h` win over insets. To keep a zone
  adaptive, override with insets (`bottom`), not a fixed `h`, unless the zone should be fixed.
- **Text fits.** Field text uses `fit: "shrink"` with a `minSize` at or above the floor (15), or `fit: "fill"` for
  heroes, plus `maxLines`/`ellipsis`. Never size text so it only fits one canvas.
- **Stacks over coordinates.** Several lines in a zone are a `group` with `stack` and `grow`, not hand-placed y's.
- **QR and barcodes** use an integer `module` only when the label is about the code (asset cards). Otherwise leave
  `module` out so the largest module that fits is chosen, and keep the 3-dot minimum in mind.
- **Bands** take their width from the zone (x 12, right 12), not a hard-coded 360 or 384.
- **Size bands.** 30×50-class (240–320 dots tall): one hero, at most 3 text rows. Tall (≥ 480): head/body/foot, §12.
  A template supports the sizes in its own band; it is not expected to turn a strip into a sign.
- **Check**: preview at the native size and at the smallest and largest sizes it claims, each with the "Long
  values" sample.
