import json
from pathlib import Path

import pytest

from p1l import pacing, protocol

FIXTURES = Path(__file__).resolve().parents[2] / "app/core/test/printer/fixtures"


def job(name):
    return [bytes.fromhex(h) for h in json.loads((FIXTURES / name).read_text())["packets"]]


def model(schedule, data, pace):
    """Replay a schedule against the print model: (most image bytes buffered, least lead in s before a run is due)."""
    table = pacing.run_times(data, pace)
    sent, t, buffered, lead = 0, None, 0, float("inf")
    for at, part in schedule:
        if part[:1] == bytes([pacing.RUN_START]) or sent:
            t = at + pace.start if t is None else t
            sent += len(part)
            freed = max([b for b, end in table if end <= at - t + 1e-9], default=0)
            buffered = max(buffered, sent - freed)
            due = [prev for (b, _), prev in zip(table, [0.0] + [e for _, e in table]) if b > sent]
            if due:
                lead = min(lead, t + due[0] - at - pace.min_gap)
    return buffered, lead


def test_runs_cover_the_data_packet():
    packets = job("job-editor-sample.json")
    table = pacing.runs(packets[2])
    assert table[-1] == (len(packets[2]), 245)
    with pytest.raises(ValueError):
        pacing.runs(b"\x3c\x01")


def test_small_job_goes_at_the_plain_pace():
    packets = job("job-p1lok.json")
    sched = pacing.plan(packets, 245)
    assert [len(p) for _, p in sched] == [8, 8, 245, 245, 245, 245, 245, 245, 70]
    assert {round(b - a, 6) for (a, _), (b, _) in zip(sched, sched[1:])} == {0.023}


@pytest.mark.parametrize("name", ["job-p1lok.json", "job-editor-sample.json"])
def test_plan_never_overruns_and_keeps_a_lead(name):
    packets = job(name)
    for pace, limit in [(pacing.Pace(min_gap=0.012, burst=1024), 1024), (pacing.Pace(), pacing.Pace().burst)]:
        sched = pacing.plan(packets, 245, pace)
        assert b"".join(p for _, p in sched) == b"".join(packets)
        gaps = [b - a for (a, _), (b, _) in zip(sched, sched[1:])]
        assert min(gaps) >= 0
        buffered, lead = model(sched, packets[2], pace)
        assert buffered <= limit
        assert lead > 0


def test_unpaced_large_job_overruns_the_model():
    packets, pace = job("job-editor-sample.json"), pacing.Pace(burst=1024)
    fast = [(i * 0.0145, p) for i, (_, p) in enumerate(pacing.plan(packets, 245, pacing.Pace(burst=10**6)))]
    assert model(fast, packets[2], pace)[0] > 3 * pace.burst


def test_parse_pace():
    assert pacing.parse_pace("dense=6,burst=900,gap=15") == pacing.Pace(6.0, 2.0, 900, 0.015, 0.0)
    with pytest.raises(ValueError):
        pacing.parse_pace("speed=3")
    assert pacing.parse_pace("default") == pacing.Pace()


def test_default_is_the_steady_phone_cadence_on_a_30x50_label():
    sched = pacing.plan(job("job-editor-sample.json"), 245)
    assert {round(b - a, 6) for (a, _), (b, _) in zip(sched, sched[1:])} == {0.023}


def test_tall_dense_job_is_held_to_the_burst():
    rows = [[1] * protocol.HEAD_DOTS if (y // 4) % 2 else [1, 0] * (protocol.HEAD_DOTS // 2) for y in range(624)]
    packets, pace = protocol.encode_rows(rows), pacing.Pace()
    sched = pacing.plan(packets, 245, pace)
    gaps = [b - a for (a, _), (b, _) in zip(sched, sched[1:])]
    assert max(gaps) > pace.min_gap + 1e-6
    assert model(sched, packets[2], pace)[0] <= pace.burst


def test_encoder_rows_match_runs():
    img_rows = [[1] * protocol.HEAD_DOTS] * 3 + [[0] * protocol.HEAD_DOTS] * 2
    data = protocol.encode_rows(img_rows)[2]
    assert pacing.runs(data)[-1][1] == 5 + protocol.FEED_ROWS
