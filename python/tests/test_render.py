import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from p1l import render  # noqa: E402
from p1l.protocol import encode_image  # noqa: E402


def test_label_sizes_match_official_app():
    # docs/protocol.md "Label sizes": 30x50 -> 384 x 240, 50x80 -> 384 x 624 (header rows 629).
    assert render.LABEL_SIZES["30x50"] == (384, 240)
    assert render.LABEL_SIZES["50x80"] == (384, 624)


def test_50x80_job_header_rows():
    img = render.text("BIG\nLABEL", size="50x80")
    assert img.size == (384, 624)
    _, size_header, _ = encode_image(img)
    assert size_header[2] | size_header[3] << 8 == 629
