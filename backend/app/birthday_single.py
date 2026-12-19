"""Static single-photo birthday frames for Classic Studio."""
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw
from app.i18n import artwork_font
from app.multi_photo import BirthdayPlan
from app.composition import compose

ASSETS = Path(__file__).parent / "assets"
DESIGNS = {
    "birthday-cake": (1536, 1024),
    "birthday-colorful": (1536, 1024),
    "birthday-burgundy": (1086, 1448),
    "birthday-collage": (1086, 1448),
}

NAME_BOXES = {
    "birthday-cake": (570, 935, 1110, 995),
    "birthday-colorful": (645, 850, 900, 925),
    "birthday-burgundy": (320, 1290, 760, 1365),
    "birthday-collage": (380, 1235, 710, 1305),
}

def normalize_name(value):
    return BirthdayPlan(template="neon", name=value).name

def birthday_frame(image, _rng, _locale, *, artwork, name=""):
    name = normalize_name(name)
    with Image.open(ASSETS / f"{artwork}.png") as overlay:
        # Clear the small alpha residue left in generated photo openings.
        with overlay.getchannel("A") as channel, channel.point(lambda v: 255 if v >= 200 else 0) as alpha, ImageChops.invert(alpha) as aperture:
            canvas = compose(image, overlay.size, aperture)
            canvas.paste(overlay, (0, 0), alpha)
        x, y, right, bottom = NAME_BOXES[artwork]
        draw = ImageDraw.Draw(canvas)
        if artwork == "birthday-cake":
            draw.rounded_rectangle((x-12,y-8,right+12,bottom+8), radius=20, fill="#fff0df", outline="#efb83f", width=3)
        if name:
            font_size = bottom-y
            while font_size > 8:
                font = artwork_font("tr", font_size)
                box = draw.textbbox((0,0), name, font=font)
                if box[2]-box[0] <= right-x and box[3]-box[1] <= bottom-y:
                    break
                font_size -= 1
            draw.text(((x+right)/2,(y+bottom)/2), name, font=font, anchor="mm", fill="#651d36" if artwork == "birthday-burgundy" else "#183c65")
        return canvas
