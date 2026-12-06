# Label stock compatibility (REEKON P1L)

Which label rolls the P1L accepts and how to choose third-party rolls.

## Summary
- REEKON states: **"Any direct thermal label up to 50 mm wide will work."** ([REEKON support](https://support.reekon.tools/hc/en-us/articles/28272463218836--P1L-Types-of-Physical-Labels))
- Use **direct-thermal** (no ribbon), **die-cut labels with gaps**, on a roll no larger than **50 mm across**.
- No chip, RFID tag or roll authentication is needed.

## Supported sizes

| Size (across head × along feed) | Official roll | Notes |
|---|---|---|
| 50 × 30 mm | 230 labels per roll, white or yellow | Default size. 384 × 240 dots |
| 50 × 80 mm | 100 labels per roll, white | 384 × 624 dots (not yet print-tested) |

- The head prints **48 mm (384 dots at 203 dpi)** of the 50 mm label width.
- Other die-cut sizes up to 50 mm wide should feed, but they need a matching template size in software.

## Media requirements

| Item | Requirement | Confidence | Source |
|---|---|---|---|
| Print technology | Direct thermal. Thermal-transfer stock (needs a ribbon) will not print. | confirmed | REEKON support (above) |
| Width | Labels ≤ 50 mm. Liner about 50–54 mm; the bay has a sliding width guide. | confirmed (label), inferred (liner) | REEKON support; PUQU Q00 user guide* |
| Format | Die-cut labels with gaps on a liner. Load face down, label edge parallel to the serrated tear bar, or it may jam. | confirmed | [Loading labels](https://support.reekon.tools/hc/en-us/articles/28272391414292--P1L-Loading-Labels-Rolls-Into-the-Printer), [FCC user manual](https://fccid.io/m/6f32735852e306e1d28a8df87b4945a34446d769967e6065ec7d81dcb77f38eb.pdf) |
| Sensing | **Gap** (transmissive) sensing expected. Avoid black-mark or continuous stock. | inferred | PUQU Q00 user guide* (has a "paper gap" setting and paper-out detection) |
| Max roll outer diameter | **50 mm** | inferred (OEM spec) | PUQU Q00 user guide* |
| Media thickness | 0.06–0.08 mm | inferred (OEM spec) | PUQU Q00 user guide* |
| Core inner diameter | **Not published.** Third-party small rolls come on about 12.7 mm or 25 mm cores. Measure yours (see below). | unknown | — |
| Gap length | **Not published.** Typical is 2–3 mm. | unknown | — |
| Chip / RFID / NFC | **None required.** The print protocol has no media handshake. Rolls made for chip-checking printers also work; the chip is ignored. | confirmed | `docs/protocol.md`; REEKON support |

\* The P1L appears to be built on the PUQU Q00/AQ00 platform: the battery in the [FCC internal photos](https://fccid.io/m/2ea526605a3cdb3a29e0d75c392f5f24a8b4cc81c4e52a66da72ebdb5f6f9c7d.pdf) carries PUQU's name, and the screen, buttons and 48 mm head match. The roll limits above come from the [PUQU Q00 user guide (PDF)](https://m.media-amazon.com/images/I/A1h49-mLwKL.pdf).

## Material and colours
- **Official stock is vinyl** (synthetic): tear and water resistant, with a removable adhesive that comes off most surfaces without residue.
- **Colours:** white and yellow. The yellow photographs anywhere from lemon to orange.
- **Synthetic** stock (vinyl, PP, PET), ideally laminated, matches the official durability. Use it for jobsite and outdoor work.
- **Paper** direct-thermal stock prints the same but tears and absorbs water. "Waterproof" on paper usually means only a topcoat. Fine for indoor or short-lived labels.
- **Adhesive:** removable (like official) or permanent/high-tack, depending on the surface.
- Coloured direct-thermal stock prints black on the coloured face. Darkness may differ slightly between brands.

## How to choose a compatible roll
1. Direct thermal, die-cut, **50 × 30 mm** (sold as 2" × 1.18" or 2" × 1.2") or **50 × 80 mm**. Labels no wider than 50 mm.
2. **Roll OD ≤ 50 mm.** A rough estimate for 50 × 30 on a 25 mm core: about 230–250 labels per roll fits, ~300 is borderline, and 500+ is too big. Large desktop and industrial rolls (1" or 3" core, 4"+ OD) do not fit.
3. Gaps between labels, no black mark. Avoid continuous rolls.
4. A core that sits on the spindle: match the official core ID.
5. Synthetic for durability, paper for cost. Be wary of "vinyl" or "waterproof" claims on listings whose spec says paper.

## Measure before buying in bulk
Measure one full official roll and the printer once. This settles the unpublished values:
1. **Core inner diameter** (calipers).
2. **Full-roll outer diameter**, and the **bay cavity** (the largest roll that still lets the lid close).
3. **Liner width** and **label width**.
4. **Label pitch** (leading edge to leading edge) and **gap length**.
5. Hold the liner up to light: no black marks on the back means gap sensing.
6. With a new roll: load it, press Feed, and check that it stops at each gap. Then print one test label and check registration.
7. Try one small pack of a new stock before ordering in quantity.
