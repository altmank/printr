"""Send schedule for one print job.

Writes without response have no flow control. Unpaced native writes (~12 ms per 245 B) of a 5.7 KB job fed blank
labels, which looks like a receive overrun. The default is one chunk every 23 ms (~10.6 KB/s, the phone's cadence),
which prints most labels clean. Nothing shows that a slower stream runs the printer dry: printing starts ~280 ms
after the first write, with ~2.5 KB already buffered.

On tall or dense labels the plan also keeps the modelled buffer under `burst` (2.5 KB): a chunk waits until the
printer would have printed enough rows to make room. The row model (`blank_ms` plus up to `dense_ms - blank_ms`
more in proportion to a row's inked span, from the first image byte + `start`) is an unmeasured guess, and the
ceiling is a conservative guard, untested on paper. `app/core/src/printer/pacing.ts` is the same planner.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Sequence

from .protocol import ROW_BYTES

RUN_START = 0x3C


@dataclass(frozen=True)
class Pace:
    dense_ms: float = 5.0     # ms to print a fully inked row
    blank_ms: float = 2.0     # ms to print a blank row
    burst: int = 2560         # most image bytes allowed in the printer's buffer (modelled)
    min_gap: float = 0.023    # s between chunks
    start: float = 0.0        # s from the first image byte to the first printed row


def runs(data: bytes) -> list[tuple[int, int]]:
    """Cumulative (byte_end, row_end) for each row run of an image-data packet."""
    out: list[tuple[int, int]] = []
    i = rows = 0
    while i < len(data):
        if data[i] != RUN_START or i + 5 > len(data):
            raise ValueError(f"not a row run at byte {i}")
        count, lead, trail = data[i + 1] | data[i + 2] << 8, data[i + 3], data[i + 4]
        i += 5 + max(0, ROW_BYTES - lead - trail)
        rows += count
        out.append((i, rows))
    if i != len(data):
        raise ValueError("row run overruns the packet")
    return out


def run_times(data: bytes, pace: Pace) -> list[tuple[int, float]]:
    """Cumulative (byte_end, s from the first printed row to the end of the run) for each row run."""
    out: list[tuple[int, float]] = []
    t = 0.0
    prev_b, prev_r = 0, 0
    for b, r in runs(data):
        span = b - prev_b - 5                      # inked bytes in this run's row
        t += (r - prev_r) * (pace.blank_ms + (pace.dense_ms - pace.blank_ms) * span / ROW_BYTES) / 1000
        out.append((b, t))
        prev_b, prev_r = b, r
    return out


def plan(packets: Sequence[bytes], chunk: int, pace: Pace = Pace()) -> list[tuple[float, bytes]]:
    """[(send time in s from the first write, chunk bytes)] for one job's packets."""
    out: list[tuple[float, bytes]] = []
    last: float | None = None
    t0: float | None = None
    for pkt in packets:
        table = run_times(pkt, pace) if pkt[:1] == bytes([RUN_START]) else None
        for i in range(0, len(pkt), chunk):
            part = pkt[i:i + chunk]
            at = 0.0 if last is None else last + pace.min_gap
            if table is not None:
                if t0 is None:
                    t0 = at + pace.start
                need = i + len(part) - pace.burst      # bytes the printer must have consumed first
                if need > 0 and last is not None:
                    done = next(t for b, t in table if b >= need)
                    at = max(at, t0 + done)
            out.append((at, part))
            last = at
    return out


def parse_pace(spec: str) -> Pace:
    """'default', or 'dense=5,blank=2,burst=2560,gap=23,start=0' (any subset; times in ms) -> Pace."""
    if spec == "default":
        return Pace()
    keys = {"dense": "dense_ms", "blank": "blank_ms", "burst": "burst", "gap": "min_gap", "start": "start"}
    kw: dict[str, float | int] = {}
    for item in filter(None, spec.split(",")):
        k, _, v = item.partition("=")
        if k not in keys or not v:
            raise ValueError(f"bad pace item {item!r}; use {', '.join(k + '=' for k in keys)}")
        kw[keys[k]] = int(v) if k == "burst" else float(v) / 1000 if k in ("gap", "start") else float(v)
    return Pace(**kw)
