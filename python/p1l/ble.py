"""BLE transport for the P1L (bleak; works on Windows/macOS/Linux)."""
from __future__ import annotations

import asyncio
import time
from typing import Callable, Iterable

from bleak import BleakClient, BleakScanner

from .pacing import Pace, plan
from .protocol import parse_status

SERVICE = "0000ae30-0000-1000-8000-00805f9b34fb"
WRITE_CHAR = "0000ae01-0000-1000-8000-00805f9b34fb"
NOTIFY_CHAR = "0000ae02-0000-1000-8000-00805f9b34fb"
NAME_PREFIX = "P1L"            # advertises as "P1L-<serial>(BLE)"
CHUNK_DELAY = 0.012            # app uses 12 ms between chunks
JOB_GAP = 1.5                  # pause between labels (not from the app; empirically fine)
IDLE_SILENCE = 1.5             # status frames come every ~0.4 s while busy; this long without one after busy = done
START_GRACE = 3.0              # no busy frame this long after the last write = the job was taken without one
IDLE_TIMEOUT = 30.0


async def _until(deadline: float) -> None:
    """Sleep until time.perf_counter() reaches deadline, to ~0.1 ms (Windows timers tick every ~15.6 ms)."""
    while (left := deadline - time.perf_counter()) > 0.017:
        await asyncio.sleep(left - 0.017)
    while time.perf_counter() < deadline:
        await asyncio.sleep(0)


class _Idle:
    """Tracks ae02 status frames so the link is never dropped while the printer is still printing."""

    def __init__(self) -> None:
        self.busy_at: float | None = None
        self.idle = False

    def frame(self, status: dict) -> None:
        if status.get("busy"):
            self.busy_at, self.idle = time.perf_counter(), False
        elif self.busy_at is not None:
            self.idle = True

    async def wait(self, sent_at: float) -> None:
        while True:
            now = time.perf_counter()
            if self.idle or now - sent_at > IDLE_TIMEOUT:
                return
            if self.busy_at is None:
                if now - sent_at > START_GRACE:
                    return
            elif now - self.busy_at > IDLE_SILENCE:
                return
            await asyncio.sleep(0.05)


async def scan(timeout: float = 8.0) -> list[tuple[str, str, int]]:
    devs = await BleakScanner.discover(timeout=timeout, return_adv=True)
    return sorted(((a, adv.local_name or d.name, adv.rssi) for a, (d, adv) in devs.items()
                   if (adv.local_name or d.name or "").startswith(NAME_PREFIX)),
                  key=lambda t: -t[2])


async def send_jobs(address: str, jobs: Iterable[list[bytes]],
                    on_status: Callable[[dict], None] | None = print,
                    pace: Pace | None = None, response: bool = False) -> None:
    """Send print jobs (each = list of packets from protocol.encode_*).

    pace: follow pacing.plan (keeps the printer's buffer from overrunning on large jobs); None = a fixed
    CHUNK_DELAY after every chunk. response: write with response (the printer acknowledges every chunk).
    Each job waits until the printer reports idle (or goes silent after busy) before the next job or disconnect.
    """
    async with BleakClient(address, timeout=20) as c:
        chunk = max(20, c.mtu_size - 3)
        idle = _Idle()

        def notified(_h, d) -> None:
            status = parse_status(bytes(d))
            idle.frame(status)
            if on_status:
                on_status(status)

        await c.start_notify(NOTIFY_CHAR, notified)
        for n, packets in enumerate(jobs):
            if n:
                await asyncio.sleep(JOB_GAP)
            idle.busy_at, idle.idle = None, False
            if pace is None:
                for pkt in packets:
                    for i in range(0, len(pkt), chunk):
                        await c.write_gatt_char(WRITE_CHAR, pkt[i:i + chunk], response=response)
                        await asyncio.sleep(CHUNK_DELAY)
            else:
                origin = time.perf_counter()
                for at, part in plan(packets, chunk, pace):
                    await _until(origin + at)
                    await c.write_gatt_char(WRITE_CHAR, part, response=response)
            await idle.wait(time.perf_counter())
