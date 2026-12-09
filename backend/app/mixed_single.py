"""Single-photo Mixed layouts; preserve supplied artwork outside its photo canvas."""
from pathlib import Path
from PIL import Image
from app.composition import compose

ARTWORK = Path(__file__).parent / "assets"
# Photo canvas coordinates exclude the border and all Paint interface controls.
PAINT_LAYOUTS = {
    "mixed-paint-portrait": ((1024, 1536), (178, 124, 974, 1272)),
    "mixed-paint-landscape": ((1536, 1024), (168, 119, 1483, 778)),
}

def paint_frame(image, _rng, _locale, *, artwork):
    _, (left, top, right, bottom) = PAINT_LAYOUTS[artwork]
    with Image.open(ARTWORK / f"{artwork}.png") as original:
        canvas = original.convert("RGB")
    with compose(image, (right-left, bottom-top)) as photograph:
        canvas.paste(photograph, (left, top))
    return canvas
