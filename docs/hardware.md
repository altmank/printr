# Hardware: REEKON P1L Tagger

| | |
|---|---|
| Model | REEKON P1-L "Tagger" construction label printer (FCC 2BBSG-RKN-P1L-001) |
| Unit | `P1L-<serial>`. The serial is shown on the OLED. |
| BLE address | Random static address, unique per unit |
| Advertised name | `P1L-<serial>(BLE)`, with service `af30` advertised |
| Radio | BLE only. It does not show up as a classic BT device and never needs Windows pairing. |
| Head | Thermal, 384 dots (48 mm), 203 dpi |
| Media | Die-cut direct-thermal labels up to 50 mm wide: 30 × 50 and 50 × 80 official, 40 × 60 and custom sizes from other rolls (`docs/labels.md`). |
| Power | Battery, USB-C charging |
| Official apps | BOLDR Pro (iOS/Android) and the older ROCK Jobsite app. The BOLDR web app **cannot print**. |

## OEM and media (2026-12-05, see `docs/labels.md`)
- The P1L is a rebadged **PUQU Q00/AQ00**. PUQU is named on the battery in the FCC internal photos. OEM spec: max roll OD 50 mm.
- The FCC report also lists BT Classic (BR/EDR). Windows' BLE scan shows BLE only, but Linux/BlueZ (2026-12-16) also lists the Classic radio: `P1L-<serial>` without "(BLE)", public address (same `CD:AC:B0` prefix, different from the BLE one), Class 0x000680 (printer), Serial Port + `fe010000-1234-5678-abcd-00805f9b34fb`. It is not the print path. The desktop app lists only names ending in "(BLE)" or advertising `af30`, and skips devices with a Class of Device (before 2026-12-19 only the class check existed, so the Classic radio could be listed and remembered before BlueZ learned its class).
- Linux/BlueZ connects (2026-12-19): reconnects use BlueZ's cached device object, which can be stale (only "forget + re-add", i.e. a fresh scan, helped). Measured: the cached connect timed out after ~20 s, then a connect right after a fresh advertisement worked in 5.8 s. So on Linux `ble_connect` always connects from a fresh sighting (unless BlueZ still holds a live link), and makes up to 3 attempts; each retry also cancels any pending/stale BlueZ connection first. Every attempt and dropped link goes to `<app data>/logs/ble.log` (Linux: `~/.local/share/tools.printr.app/logs/ble.log`).
- REEKON support: any direct-thermal label up to 50 mm wide works. There is no RFID chip or label handshake.

## Printable area, 30x50 (2026-12-05, user measurement of print P5)
Test image: the "P1L OK" frame. It is a 2-dot stroke whose outer edge sits 8 dots (1.0 mm) inside the 384×240 bitmap on every side, so the outer frame is 368×224 dots = 46.0×28.0 mm.
Axes: x runs across the head (384 dots = 48 mm), along the label's 50 mm side. y is the feed direction (240 rows = 30 mm), along the 30 mm side.

| Measured gap from frame to label edge | Implication |
|---|---|
| Left/right (head axis): 1–1.5 mm | A centred 48 mm head on a 50 mm face would leave 2.0 mm. The ~1.25 mm measured means the face is ~48.5 mm wide, with the bitmap edge ~0.25 mm inside the face edge. The head is centred within ruler precision (≤ ±0.25 mm ≈ 2 dots). |
| Top/bottom (feed): 0.3–0.5 mm, equal at both ends | No feed offset beyond ±0.1 mm. The face is ~28.8 mm long, so the 30 mm bitmap overhangs ~0.6 mm at each end: rows ~0–4 and ~235–239 land off the face. |

- The 384×240 image is about the size of the real face, slightly larger along the feed. The usable area is the face itself. Core's default safe margin (`DEFAULT_MARGIN_DOTS` = 8 dots = 1 mm) keeps content off the overhanging rows.
- Default calibration offset: x 0, y 0. It is user-adjustable in dots (`toHeadBitmap(..., { offset })`) because rolls may differ.
- Caveat: ruler precision is ±0.25 mm, and the face size is inferred, not measured. A confirming measurement (face width/length, and left and right gaps separately) is pending.

## Dense labels pause mid-print (2026-12-05, stress print)
A ~95% black 30x50 label (12.7 KB job, every row distinct) printed complete, but it paused once partway and then resumed. All data had arrived 1.2 s into the job, and the printer stayed busy until ≥2.7 s. So the pause can't be starvation. Why it pauses is unknown (heat or power limiting is a guess; byte 4 of the status frame dipped `3c→38→3a→3b→3c`, and its meaning is open). Very dense rows seem to take ~10 ms each, about 2× the planner's 5 ms guess.

## Stall after a heavy band (GARBAGE PICKUP, 2026-12-05/06, unresolved)
**Summary:** physical, most likely the label (vinyl) sticking to the head at the change from a full-width black band to blank. No driver change has fixed it. Cleaning the head and platen made it complete again; everything below failed.

- The label: blank rows 0–7, a full-width black title bar with white text (rows 8–47), a blank run (rows 48–59), light content below.
- It fails intermittently, roughly 2 clean prints in 10: stutter, a catch line, a stall right after the bar with nothing printed after it, or a feed that stops short of the cut line. The same bytes in the same chunks give different outcomes, so it is not a parse fault.
- It is not the transport. It fails from Python, the desktop app and the phone app at 23 ms and at 40 ms, and in the official app (photo of the same bitmap).
- A faint burn line appears at the stall, which points at the paper stopping while the head keeps firing. Turned 180° (bar last) it printed correctly but the feed stopped short.
- Labels without a heavy band (breaker, plant marker) print clean.
- Bar width (user tests, 2026-12-06): bars about 50% of the label width print fine. The 12-dot inset bar (360 of 384 dots, 94%) still sticks, so insetting doesn't help: the label is wider than the head, and the old "full-width" bar was already inset on the paper. The threshold between 50% and 94% is unknown and is being narrowed with test prints. Core's `stickRisk` flags bands of 8+ rows that are 80% black across a span wider than 55% of the label (212+ of 384 dots).
- A single thin full-width black line seems to trigger it too (user, 2026-12-06). So it looks like black dots per row, not bar thickness; `stickRisk`'s 8-row minimum would miss that. The threshold is still unknown.
- Leading guess (independent review, 2026-12-06): the paper stalls at the change from the heavy band to the blank run. Re-encoding the blank runs (below) didn't help.
- The gap sensor is on the roll side of the head, so printed ink never passes it.
- Re-encoding the blank runs (`3C cnt 00 2F 00 00`, Job A, 2026-12-06): the motor ran but the label didn't move. After a manual feed it printed and stopped at the bar. That's mechanical, not encoding.
- After cleaning the head and platen with isopropyl alcohol (2026-12-06), stock GARBAGE PICKUP at 23 ms: a slight stick, but it reached the end of the label; the print is misaligned after the bar. Better than before cleaning. It still sticks at the change from band to blank.
- Trailing-edge relief (the bar's last 7 rows at a 1/2 checker, after cleaning): the stick sounded different, the print still wasn't clean, and the bar had a visible light strip.
- Failed, all of them (single prints of an intermittent fault, but none helped): band thinning to 7/8, 3/4, 1/2-row and 1/4; trailing-edge relief; re-encoded blank runs; a faster start (12 ms, 15.4 ms); a slower pace (40 ms); turning the label 180°. The official app fails the same way.

## GATT dump (2026-12-05)
```
1800 Generic Access   2a00 device name = "P1L-<serial>(BLE)"
ae30                  ae01 write/write-nr     ae02 notify      <- print channel
ae3a                  ae3b write/write-nr     ae3c notify      <- unknown, unused
```
Check it with a GATT browser such as nRF Connect.

## Other BLE devices seen nearby (don't confuse these with the printer)
- `SimpleBLEPeripheral` (25:03:05:48:B2:09). It also has an `ae30` service, but it is **not** the printer; it echoes writes back.
- `R-51100GBN250-*`: Beken `ffe0` devices, probably battery BMSs.
- `105830_B890`: needs authentication.

## PC setup that works
- Windows 11, MediaTek RZ616 BT adapter, Python 3.11, `bleak` (version as installed on 2026-12-05).
- The printer just needs to be switched on.
