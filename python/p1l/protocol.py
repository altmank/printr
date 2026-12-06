"""P1L wire protocol: bitmap -> print-job packets. Pure functions, no I/O.

Spec: docs/protocol.md.
"""
from __future__ import annotations

from typing import Sequence

HEAD_DOTS = 384               # dots across the print head (48 mm @ 8 dots/mm)
ROW_BYTES = HEAD_DOTS // 8    # 48
DOTS_PER_MM = 8               # 203 dpi
FEED_ROWS = 5                 # blank rows the app appends after every image
THRESHOLD = 128               # luma < 128 => black (app's threshold)

JOB_HEADER = bytes([0x3A, 0x5A, 0, 0, 0, 0, 0, 0x0A])   # ":Z\0\0\0\0\0\n"


def row_run(row: Sequence[int], count: int) -> bytes:
    """Encode `count` repetitions of one row. row = HEAD_DOTS values, 1 = black.

    Record: '<' cntL cntH lead trail [bits...]
      lead/trail = all-white bytes skipped at left/right; MSB-first bits.
      Blank row => lead=48, trail=0, no bit bytes.
    """
    row = list(row)
    try:
        first = row.index(1)
    except ValueError:
        return bytes([0x3C, count & 0xFF, (count >> 8) & 0xFF, ROW_BYTES, 0])
    last = len(row) - 1 - row[::-1].index(1)
    lead = first // 8
    trail = (len(row) - 1 - last) // 8
    bits = row[lead * 8: len(row) - trail * 8]
    packed = bytearray()
    for i in range(0, len(bits), 8):
        b = 0
        for k, px in enumerate(bits[i:i + 8]):
            if px:
                b |= 1 << (7 - k)
        packed.append(b)
    return bytes([0x3C, count & 0xFF, (count >> 8) & 0xFF, lead, trail]) + bytes(packed)


def encode_rows(rows: Sequence[Sequence[int]]) -> list[bytes]:
    """rows: list of HEAD_DOTS-long 0/1 rows. Returns the 3 job packets."""
    rows = [list(r) for r in rows] + [[0] * HEAD_DOTS for _ in range(FEED_ROWS)]
    data = bytearray()
    start = 0
    for i in range(1, len(rows) + 1):
        if i == len(rows) or rows[i] != rows[start]:
            data += row_run(rows[start], i - start)
            start = i
    n = len(rows)
    size_header = bytes([0x3A, ROW_BYTES, n & 0xFF, (n >> 8) & 0xFF,
                         len(data) & 0xFF, (len(data) >> 8) & 0xFF, 0, FEED_ROWS])
    return [JOB_HEADER, size_header, bytes(data)]


def encode_image(img) -> list[bytes]:
    """PIL image, HEAD_DOTS wide (any height). Dark pixels (< THRESHOLD) print."""
    img = img.convert("L")
    if img.width != HEAD_DOTS:
        raise ValueError(f"image must be {HEAD_DOTS} px wide, got {img.width}")
    px = img.load()
    rows = [[1 if px[x, y] < THRESHOLD else 0 for x in range(HEAD_DOTS)]
            for y in range(img.height)]
    return encode_rows(rows)


def parse_status(data: bytes) -> dict:
    """Best-effort decode of an ae02 notification (mostly unknown)."""
    d = {"raw": data.hex()}
    if len(data) == 8 and data[0] == 0x3A and data[-1] == 0x0A:
        d["busy"] = bool(data[1] & 0x08)
    return d
