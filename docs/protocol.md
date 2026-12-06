# P1L print protocol

Status: **verified**. A label printed correctly on 2026-12-05 using `python/p1l`.

## Transport (BLE GATT)
| Role | UUID | Properties |
|---|---|---|
| Print service (`PRINT_A`) | `0000ae30-0000-1000-8000-00805f9b34fb` | |
| Write | `0000ae01-…` | write, write-without-response |
| Notify (status) | `0000ae02-…` | notify |
| 2nd service | `0000ae3a-…` with `ae3b` (write) / `ae3c` (notify) | not used |

- The device advertises service `af30`. All print data goes to `ae30` / `ae01`.
- Sequence:
  1. Request MTU 512. Windows negotiates 248.
  2. Subscribe to `ae02`.
  3. Send each packet with write-without-response, in chunks of **MTU − 3** bytes, **one chunk every 23 ms** (see Job write schedule).
  4. Use a job timeout of about 20 s.
- No pairing, bonding or authentication is needed.

## Coordinate system
- The head is **384 dots = 48 bytes** wide, at 8 dots/mm (203 dpi).
- Row 0 prints first. Each row runs across the head, MSB of byte 0 is the leftmost dot, and **1 = black**.
- A 30×50 label is **384 wide × 240 rows**. The 50 mm side lies across the head, and 2 mm of it can't be printed.

### Label sizes
All stocks feed with the label's width across the head. The only per-size difference on the wire is the row count in the size header. There is no size, gap or length command.

| Size | Sent (w × rows) | Header rows | Printed on paper |
|---|---|---|---|
| 30x50 | 384 × 240 | 245 | yes |
| 50x80 | 384 × 624 (49 × 78 mm printable; the right 8 dots stay blank) | 629 | not yet |
| 40x60 | 384 × 480 (label is 320 dots wide, placed in the row) | 485 | not yet |

Sizes are defined in `app/core/src/schema/media.ts`.

## Job format
A job is 3 packets, written back to back on `ae01`:

### 1. Job header (8 bytes, constant)
```
3A 5A 00 00 00 00 00 0A        ":Z" 00×5 "\n"
```

### 2. Size header (8 bytes)
```
3A 30 RL RH DL DH 00 05
```
- `0x30` = 48 bytes per row. It is always 48.
- `RH:RL` = total rows, little-endian = image rows + **5** blank feed rows, always appended.
- `DH:DL` = length of packet 3 in bytes, little-endian.
- `00 05` = `0, FEED_ROWS`: byte 7 matches the feed-row count, but whether the firmware reads it as feed rows or as a mode flag is unconfirmed. Byte 6 might be the high byte of a 16-bit field.
- Any row count works on the wire: rows ≤ 65535, and packet 3 must stay ≤ 65535 bytes (about 1200 rows in the worst case).

### 3. Row data
Consecutive identical rows are grouped into runs. Each run is one record:
```
3C CL CH LEAD TRAIL [BITS...]
```
- `CH:CL` = repeat count (LE).
- `LEAD` = all-white bytes skipped on the left. It is `floor(firstBlackIndex / 8)`.
- `TRAIL` = all-white bytes skipped on the right. It is `floor(distanceFromLastBlackToEnd / 8)`.
- `BITS` = the remaining `48 − LEAD − TRAIL` bytes, MSB-first.
- A blank run is written as `3C CL CH 30 00` (LEAD = 48) with no bits.

### Custom label sizes
Third-party rolls (first target: **40 × 60 mm**, Phomemo M110 / Supvan T50M stock) use the same three packets. There is no size, gap, black-mark, locate or feed command.
- **Rows** = length along the feed × 8. 40×60 → 480 rows, header rows 485.
- **Width**: rows are always 48 bytes. A label narrower than 48 mm covers part of the head. Our engine draws the label at its own width (40 mm → 320 dots) and `toHeadBitmap` (`app/core/src/render/head.ts`) places it into the 384-dot row at `(384 − w)/2 + offset.x`, so 40 mm sits at dot 32 by default.
- **Physical position**: the OEM PUQU Q00 quick guide (§05) says "put the paper roll to the left … slide the baffle to the left … lock". The roll registers against a fixed wall with one sliding baffle; guides are not spring-centred. Which side is dot 0 is **unverified**. The OEM app has software Horizontal/Vertical Offset settings in mm.
- **Default = centred**. Before calibration that limits the error to ~5 mm on one side, where guessing the wrong edge would cost ~10 mm. PrintR stores a per-roll calibration offset `{x, y}` in dots, set from one ruler test print.
- **Feed to gap or tear** is done by the firmware's gap sensor (OLED menu: paper gap, auto feed). Nothing is sent after the job.
- Paper test plan for 40×60 (a few labels, user approval): (1) a 384-dot ruler with ticks every 8 dots, to find which edge is dot 0 and the offset; (2) 480 + 5 rows, checking that it stops at the gap; (3) a job shorter than the pitch, checking whether it feeds to the next gap; (4) byte 7 = `00`/`0A` once; (5) check the OLED paper-gap and auto-feed settings.

## Image preparation
1. Render the label at its dot size, turned to match the feed direction.
2. Convert to grayscale: luma = `0.299R + 0.587G + 0.114B`.
3. Threshold at 128, or dither (Floyd–Steinberg) for photos.
4. Map each pixel: luma < 128 → 1 (black), otherwise 0.
5. Encode to the 3 packets above.
- Anything wider than 384 dots is clipped by the head.
- PrintR's version: `toBitmap1` in `app/core` (dither) and `encodeJob` (encode).

## Status notifications (`ae02`)
These are 8 bytes, in the form `3A xx 94 00 yy 3C 00 0A`. Examples from one print:
```
3a 00 94 00 3c 3c 00 0a   (before)
3a 08 94 00 39 3c 00 0a   (printing)
3a 08 94 00 38 3c 00 0a
3a 00 94 00 3c 3c 00 0a   (done)
```
- Byte 1 bit 3 looks like **busy**.
- Byte 4 dips while printing, which suggests it is voltage or battery.
- A print on 2026-12-05 (chunk 180, 12 ms): idle `3a0094003c3c000a` right after the first write; busy `3a0894003a3c000a` / `3a0894003b3c000a` about every 400 ms for ~1.2 s; then no more frames, and no final idle frame while still connected. **Treat ~1.5 s of silence after busy as done.**
- For several copies, pause about 1.5 s (labels under 31 mm long) or 2.5 s between jobs.

## Job write schedule (every transport)
Reference: `python/p1l` print P1, 2026-12-05 (fed properly). Trace: `app/core/test/printer/fixtures/python-p1lok-real.trace.json`.
1. Connect, then subscribe to `ae02` before the first write. Send no other setup writes.
2. Write the 3 packets in order. Chunk each packet on its own to MTU − 3 (MTU 248 on Windows gives 245 B). A chunk never spans two packets, so each 8-byte header goes as its own write.
3. Use write-without-response, one chunk every **23 ms**, start to start (`planJob` in `app/core/src/printer/pacing.ts`, `python/p1l/pacing.py`). There is no flow control. Evidence, mostly single prints (one per condition):
   - **Measured:** unpaced native writes (~12–15 ms per 245 B) of a 5.7 KB job fed ~7 blank labels. It looks like an ingest overrun. Jobs at or under 1556 B printed fine at ~15 ms.
   - **Measured:** 23 ms per 245 B (~10.6 KB/s, the phone's cadence) prints most labels clean, including a ~95% black 12.7 KB stress label (one mid-print pause, no shift).
   - **Measured:** printing (busy) starts ~260–300 ms after the first write, by which time ~2.5 KB has arrived at 23 ms. The stress label held ≥~6 KB with no overrun, so the overrun above is a rate limit, not a full buffer.
   - **Not established:** that gaps or slow sending starve the head. Earlier notes said so; the prints behind that claim were of GARBAGE PICKUP, which fails intermittently at any pace and on the official app too (`docs/hardware.md`). A steady 40 ms delivered that whole job before printing was half done and it still failed.
   - **Guess:** the planner's 2.5 KB modelled ceiling on tall or very dense labels. It is a conservative guard, untested on paper.
4. After the last write the printer reports busy about every 400 ms for ~1.2 s (30x50), then goes silent. No idle frame follows. **1.5 s of silence = done.**
5. Staying connected after the job is fine: print P5 (python, held the link ~11 s past the last busy frame) fed properly, with the feed finishing before the disconnect. Disconnecting after the job (python: ~2.5 s) is a battery/convenience choice, not feed-critical. If you do release, never drop the link while the printer still reports busy (`Printer` `releaseAfterMs` enforces this).
6. Only one central at a time. A connected phone app stops the printer advertising. A second app reconnecting during a feed is suspected to make the feed stutter (unconfirmed).

Check a transport against this with `compareSchedule` (`app/core/src/transport/tracing.ts`) or `app/core/test/printer/trace-compare.test.ts` (`TRACE=...`).

## Things that did NOT get a response
None of these produced a notification. The firmware is Reekon/vendor-specific, not a generic protocol:
- TSPL (`~!T`, `~!I`, `ESC !?`)
- ESC/POS (`DLE EOT n`, `GS I`)
- Phomemo (`1F 11 xx`)
- Niimbot heartbeat
