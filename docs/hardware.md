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
- The FCC report also lists BT Classic (BR/EDR), but our unit shows BLE only.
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
