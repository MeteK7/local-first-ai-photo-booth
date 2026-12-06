"""Static single-photo birthday frames for Classic Studio."""
from pathlib import Path
from PIL import Image, ImageChops
from app.composition import compose

ASSETS = Path(__file__).parent / "assets"
DESIGNS = {
    "birthday-cake": (1536, 1024),
    "birthday-colorful": (1536, 1024),
    "birthday-burgundy": (1086, 1448),
    "birthday-collage": (1086, 1448),
}

def birthday_frame(image, _rng, _locale, *, artwork):
    with Image.open(ASSETS / f"{artwork}.png") as overlay:
        # Clear the small alpha residue left in generated photo openings.
        with overlay.getchannel("A") as channel, channel.point(lambda v: 255 if v >= 200 else 0) as alpha, ImageChops.invert(alpha) as aperture:
            canvas = compose(image, overlay.size, aperture)
            canvas.paste(overlay, (0, 0), alpha)
        return canvas
