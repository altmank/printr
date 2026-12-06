import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from p1l.protocol import HEAD_DOTS, JOB_HEADER, encode_rows, row_run  # noqa: E402


def test_blank_row():
    assert row_run([0] * HEAD_DOTS, 7) == bytes([0x3C, 7, 0, 48, 0])


def test_single_dot_left():
    row = [0] * HEAD_DOTS
    row[0] = 1
    # lead 0, trail 47, one byte 0x80
    assert row_run(row, 1) == bytes([0x3C, 1, 0, 0, 47, 0x80])


def test_dot_in_middle():
    row = [0] * HEAD_DOTS
    row[17] = 1          # byte 2, bit 1
    assert row_run(row, 300) == bytes([0x3C, 300 & 0xFF, 300 >> 8, 2, 45, 0x40])


def test_job_headers():
    rows = [[0] * HEAD_DOTS for _ in range(240)]
    h1, h2, data = encode_rows(rows)
    assert h1 == JOB_HEADER
    # 240 + 5 feed rows, all identical => one blank run
    assert data == bytes([0x3C, 245, 0, 48, 0])
    assert h2 == bytes([0x3A, 48, 245, 0, len(data), 0, 0, 5])
