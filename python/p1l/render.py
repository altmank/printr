"""Render label content to a printable 1-bit PIL image."""
from __future__ import annotations

from PIL import Image, ImageDraw, ImageFont, ImageOps

from .protocol import DOTS_PER_MM, HEAD_DOTS

# Label sizes the official app offers: (across head mm, along feed mm). Default '30x50'.
# Across-head is capped by the 384-dot head (48 mm) even on 50 mm stock.
LABEL_SIZES = {
    "30x50": (HEAD_DOTS, 30 * DOTS_PER_MM),    # 384 x 240 — verified
    # docs/protocol.md "Label sizes": 392x624 canvas, no rotation, rows clipped to 384.
    "50x80": (HEAD_DOTS, 78 * DOTS_PER_MM),    # 384 x 624 — not yet printed
}
DEFAULT_SIZE = "30x50"


def _font(size: int, bold: bool = True):
    for name in (["arialbd.ttf", "segoeuib.ttf"] if bold else ["arial.ttf", "segoeui.ttf"]):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            pass
    return ImageFont.load_default(size)


def blank(size: str = DEFAULT_SIZE) -> Image.Image:
    return Image.new("L", LABEL_SIZES[size], 255)


def text(content: str, size: str = DEFAULT_SIZE, margin: int = 10,
         max_pt: int = 120, bold: bool = True) -> Image.Image:
    """Largest font that fits all lines, centered."""
    img = blank(size)
    W, H = img.size
    d = ImageDraw.Draw(img)
    for pt in range(max_pt, 8, -2):
        f = _font(pt, bold)
        spacing = pt // 6
        bbox = d.multiline_textbbox((0, 0), content, font=f, spacing=spacing, align="center")
        w, h = bbox[2] - bbox[0], bbox[3] - bbox[1]
        if w <= W - 2 * margin and h <= H - 2 * margin:
            break
    d.multiline_text(((W - w) / 2 - bbox[0], (H - h) / 2 - bbox[1]), content,
                     font=f, fill=0, spacing=spacing, align="center")
    return img.convert("1", dither=Image.Dither.NONE)


def image(path: str, size: str = DEFAULT_SIZE, rotate: bool = False) -> Image.Image:
    """Scale to fit, center, Floyd–Steinberg dither."""
    src = Image.open(path).convert("L")
    if rotate:
        src = src.rotate(90, expand=True)
    canvas = blank(size)
    src = ImageOps.contain(src, canvas.size)
    canvas.paste(src, ((canvas.width - src.width) // 2, (canvas.height - src.height) // 2))
    return canvas.convert("1")
