"""Command line: python -m p1l --text "Hello" | --image f.png | --scan"""
from __future__ import annotations

import argparse
import asyncio

from . import ble, pacing, protocol, render


def main(argv=None):
    ap = argparse.ArgumentParser(prog="p1l", description="Print to a REEKON P1L Tagger")
    ap.add_argument("--text", help="text to print; \\n for new lines")
    ap.add_argument("--image", help="image file to print")
    ap.add_argument("--rotate", action="store_true", help="rotate image 90 degrees first")
    ap.add_argument("--regular", action="store_true", help="non-bold font")
    ap.add_argument("--size", default=render.DEFAULT_SIZE, choices=render.LABEL_SIZES)
    ap.add_argument("--copies", type=int, default=1)
    ap.add_argument("--pace", metavar="SPEC", help="pace chunks for the printer's buffer: 'default' (one chunk every "
                    "23 ms, slower only when >2.5 KB would be buffered) or e.g. dense=5,blank=2,burst=2560,gap=23 (ms)")
    ap.add_argument("--with-response", action="store_true", help="write with response (acknowledged chunks)")
    ap.add_argument("--address", help="BLE address (default: first P1L found by scan)")
    ap.add_argument("--preview", help="save rendered label PNG instead of printing")
    ap.add_argument("--scan", action="store_true", help="list nearby P1L printers")
    a = ap.parse_args(argv)

    if a.scan:
        for addr, name, rssi in asyncio.run(ble.scan()):
            print(addr, name, rssi)
        return

    if a.text is not None:
        img = render.text(a.text.replace("\\n", "\n"), a.size, bold=not a.regular)
    elif a.image:
        img = render.image(a.image, a.size, a.rotate)
    else:
        ap.error("give --text or --image")

    if a.preview:
        img.save(a.preview)
        print("saved", a.preview)
        return

    address = a.address
    if not address:
        found = asyncio.run(ble.scan(6))
        if not found:
            raise SystemExit("No P1L printer found. Is it on? (or pass --address)")
        address, name, _ = found[0]
        print("printer:", name, address)
    job = protocol.encode_image(img)
    pace = None if a.pace is None else pacing.parse_pace(a.pace)
    asyncio.run(ble.send_jobs(address, [job] * a.copies, pace=pace, response=a.with_response))
    print(f"sent {a.copies} label(s)")
