"""BLE transport for the P1L (bleak; works on Windows/macOS/Linux)."""
from __future__ import annotations

import asyncio
from typing import Callable, Iterable

from bleak import BleakClient, BleakScanner

from .protocol import parse_status

SERVICE = "0000ae30-0000-1000-8000-00805f9b34fb"
WRITE_CHAR = "0000ae01-0000-1000-8000-00805f9b34fb"
NOTIFY_CHAR = "0000ae02-0000-1000-8000-00805f9b34fb"
NAME_PREFIX = "P1L"            # advertises as "P1L-<serial>(BLE)"
CHUNK_DELAY = 0.012            # app uses 12 ms between chunks
JOB_GAP = 1.5                  # pause between labels (not from the app; empirically fine)


async def scan(timeout: float = 8.0) -> list[tuple[str, str, int]]:
    devs = await BleakScanner.discover(timeout=timeout, return_adv=True)
    return sorted(((a, adv.local_name or d.name, adv.rssi) for a, (d, adv) in devs.items()
                   if (adv.local_name or d.name or "").startswith(NAME_PREFIX)),
                  key=lambda t: -t[2])


async def send_jobs(address: str, jobs: Iterable[list[bytes]],
                    on_status: Callable[[dict], None] | None = print) -> None:
    """Send print jobs (each = list of packets from protocol.encode_*)."""
    async with BleakClient(address, timeout=20) as c:
        chunk = max(20, c.mtu_size - 3)
        if on_status:
            await c.start_notify(NOTIFY_CHAR, lambda _h, d: on_status(parse_status(bytes(d))))
        for packets in jobs:
            for pkt in packets:
                for i in range(0, len(pkt), chunk):
                    await c.write_gatt_char(WRITE_CHAR, pkt[i:i + chunk], response=False)
                    await asyncio.sleep(CHUNK_DELAY)
            await asyncio.sleep(JOB_GAP)
        await asyncio.sleep(1.0)
