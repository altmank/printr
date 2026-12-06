"""Generate byte-exact encoder fixtures for the TypeScript port (app/core/src/encode/encode.ts).

For each case writes, into app/core/test/fixtures/encode/:
  {name}.bits  packed Bitmap1 bytes (MSB-first, 1 = black, stride = 48)
  {name}.job   the concatenated packets from p1l.protocol
  {name}.json  {"width", "height", "packetLengths"}

Run from the repo root:  python python/tools/gen_encode_fixtures.py
"""
from __future__ import annotations

import json
import random
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "python"))

from p1l import render  # noqa: E402
from p1l.protocol import HEAD_DOTS, THRESHOLD, encode_rows  # noqa: E402

OUT = ROOT / "app" / "core" / "test" / "fixtures" / "encode"

Row = list[int]


def blank_row() -> Row:
    return [0] * HEAD_DOTS


def rows_of(height: int, fn) -> list[Row]:
    return [[fn(x, y) for x in range(HEAD_DOTS)] for y in range(height)]


def single_dot(col: int, row: int = 10, height: int = 240) -> list[Row]:
    return rows_of(height, lambda x, y: int(x == col and y == row))


def text_rows() -> list[Row]:
    img = render.text("PIPE\nL-001").convert("L")
    px = img.load()
    return [[1 if px[x, y] < THRESHOLD else 0 for x in range(img.width)] for y in range(img.height)]


def random_rows() -> list[Row]:
    rng = random.Random(1234)
    rows: list[Row] = []
    while len(rows) < 240:
        row = [1 if rng.random() < 0.08 else 0 for _ in range(HEAD_DOTS)]
        rows += [row] * rng.choice([1, 1, 2, 5])   # some identical runs
    return rows[:240]


CASES: dict[str, list[Row]] = {
    "blank": rows_of(240, lambda x, y: 0),
    "black": rows_of(240, lambda x, y: 1),
    "checker": rows_of(240, lambda x, y: (x + y) & 1),
    "text-pipe": text_rows(),
    "dot-col0": single_dot(0),
    "dot-col383": single_dot(383),
    "byte-edges": rows_of(240, lambda x, y: int(x in (7, 8, 375, 376) and y % 3 == 0)),
    "long-run": [blank_row()] * 3 + rows_of(700, lambda x, y: int(100 <= x < 140)) + [blank_row()] * 2,
    "rows-300": rows_of(300, lambda x, y: int((x * 7 + y * 3) % 23 < (y % 11))),
    "random": random_rows(),
    "height-1": rows_of(1, lambda x, y: int(x % 5 == 0)),
}


def pack(rows: list[Row]) -> bytes:
    out = bytearray()
    for row in rows:
        for i in range(0, HEAD_DOTS, 8):
            b = 0
            for k in range(8):
                if row[i + k]:
                    b |= 0x80 >> k
            out.append(b)
    return bytes(out)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for name, rows in CASES.items():
        assert all(len(r) == HEAD_DOTS for r in rows), name
        packets = encode_rows(rows)
        (OUT / f"{name}.bits").write_bytes(pack(rows))
        (OUT / f"{name}.job").write_bytes(b"".join(packets))
        meta = {"width": HEAD_DOTS, "height": len(rows), "packetLengths": [len(p) for p in packets]}
        (OUT / f"{name}.json").write_text(json.dumps(meta) + "\n")
        print(f"{name:12s} {len(rows):4d} rows  packets {meta['packetLengths']}")


if __name__ == "__main__":
    main()
