"""Usage: python -I app/core/dev/pytrace.py JOB.json OUT.trace.json [--dry | --confirm-print] [--address AA:BB:..]
       [--pace default | dense=5,blank=2,burst=2560,gap=23] [--with-response]   (a job file with "at": [ms...] sends on that schedule)
Run python/p1l's UNMODIFIED ble.send_jobs with a fixed job file and record a wire trace (same JSON shape as
app/core TracingTransport). --dry swaps BleakClient for a stub (no Bluetooth). Real mode needs --confirm-print."""
import argparse, asyncio, json, sys, time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "python"))  # repo/python
import p1l.ble as ble
from p1l.pacing import parse_pace
from p1l.protocol import parse_status

ap = argparse.ArgumentParser()
ap.add_argument("job"); ap.add_argument("out")
ap.add_argument("--dry", action="store_true"); ap.add_argument("--confirm-print", action="store_true")
ap.add_argument("--address", default="CD:AC:B0:C5:33:EF")
ap.add_argument("--mtu", type=int, default=248, help="dry mode: pretend MTU")
ap.add_argument("--hold-ms", type=int, default=0,
                help="stay connected this much longer before disconnecting (send_jobs itself waits 2.5 s after the job)")
ap.add_argument("--pace", help="pace spec for send_jobs (see p1l --pace)")
ap.add_argument("--with-response", action="store_true", help="write with response")
a = ap.parse_args()
pace = None if a.pace is None else parse_pace(a.pace)
if not a.dry and not a.confirm_print:
    sys.exit("refusing: real print needs --confirm-print")
job = json.load(open(a.job))
packets = [bytes.fromhex(h) for h in job["packets"]]
if "at" in job:  # explicit schedule: start of chunk i in ms after the first write (chunks of maxChunk per packet)
    chunk = job.get("maxChunk", 245)
    parts = [p[i:i + chunk] for p in packets for i in range(0, len(p), chunk)]
    if len(parts) != len(job["at"]):
        sys.exit(f"job has {len(parts)} chunks of {chunk} B but {len(job['at'])} 'at' entries")
    ble.plan = lambda _packets, _chunk, _pace: [(ms / 1000, part) for ms, part in zip(job["at"], parts)]
    pace = pace or parse_pace("default")

events, origin = [], [None]
def t():
    return 0.0 if origin[0] is None else round((time.perf_counter() - origin[0]) * 1000, 1)

Real = ble.BleakClient
class Traced(Real if not a.dry else object):
    def __init__(self, address, **kw):
        if not a.dry: super().__init__(address, **kw)
    @property
    def mtu_size(self):
        return a.mtu if a.dry else super().mtu_size
    async def __aenter__(self):
        if not a.dry: await super().__aenter__()
        events.append({"kind": "connect", "t": t()}); return self
    async def __aexit__(self, *exc):
        if a.hold_ms: await asyncio.sleep(a.hold_ms / 1000)
        events.append({"kind": "disconnect", "t": t(), "by": "us"})
        if not a.dry: await super().__aexit__(*exc)
    async def start_notify(self, char, cb):
        if not a.dry: await super().start_notify(char, cb)
    async def write_gatt_char(self, char, data, response=False):
        if origin[0] is None: origin[0] = time.perf_counter()
        s = t()
        if not a.dry: await super().write_gatt_char(char, data, response=response)
        events.append({"kind": "write", "start": s, "end": t(), "len": len(data), "hex": bytes(data).hex()})
ble.BleakClient = Traced

def on_status(d):
    events.append({"kind": "status", "t": t(), "raw": d["raw"]})
    print(f"{t():9.1f}  status {d['raw']}  busy={d.get('busy')}")

async def run():
    target = a.address
    if not a.dry:
        # Active scan first (10-20 s, see CLAUDE.md): connecting by bare address fails if Windows hasn't seen it lately.
        from bleak import BleakScanner
        dev = await BleakScanner.find_device_by_filter(
            lambda d, adv: d.address.upper() == a.address.upper() or (adv.local_name or d.name or "").startswith("P1L"),
            timeout=20, scanning_mode="active")
        if dev is None:
            sys.exit("printer not advertising (off, asleep, or connected to another app such as an open browser tab)")
        print(f"found {dev.name} [{dev.address}]")
        target = dev
    await ble.send_jobs(target, [packets], on_status=on_status, pace=pace, response=a.with_response)

asyncio.run(run())
chunk = max(20, (a.mtu if a.dry else 0) - 3) if a.dry else None
json.dump({"source": "python/p1l ble.send_jobs" + (" (dry stub)" if a.dry else ""), "maxChunk": chunk or 245,
           "chunkDelayMs": 12, "pace": None if pace is None else vars(pace), "response": a.with_response,
           "events": events}, open(a.out, "w"), indent=1)
w = [e for e in events if e["kind"] == "write"]
print("writes", [e["len"] for e in w]); print("starts", [e["start"] for e in w])
print("other", [e for e in events if e["kind"] != "write"])
