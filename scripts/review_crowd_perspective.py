"""Make contact sheets and native detail crops for the bounded live comparison."""

import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont, ImageOps

ROOT = Path(__file__).resolve().parents[1]
REVIEW = ROOT / ".tools/crowd-perspective-study"


def review():
    attempts = json.loads((REVIEW / "live-attempts.json").read_text(encoding="utf-8"))["attempts"]
    finished = [entry for entry in attempts if entry["state"] == "completed"]
    if not finished:
        raise ValueError("No completed live outputs are available for review.")
    font = ImageFont.truetype("C:/Windows/Fonts/arial.ttf", 20)
    detail_font = ImageFont.truetype("C:/Windows/Fonts/arial.ttf", 16)
    width, height = 380, 570
    board = Image.new("RGB", (width*4, (height+66)*2+36), "white")
    draw = ImageDraw.Draw(board)
    sources = [(ROOT / "frontend/e2e/fixtures/fictional-customer.jpg", "Original source (fictional)"),
               (REVIEW / "solo-2-3/compensated.jpg", "Offline geometric layout guide")]
    for row, (path, title) in enumerate(sources):
        with Image.open(path) as image:
            board.paste(ImageOps.contain(image, (width, height)), (0, row*(height+66)+50))
        draw.text((10, row*(height+66)+12), title, font=font, fill="black")
    for entry in finished:
        row, column = (0 if entry["arm"] == "prompt" else 1), entry["repeat"]
        with Image.open(entry["file"]) as image:
            board.paste(image.resize((width, height), Image.Resampling.LANCZOS), (column*width, row*(height+66)+50))
        draw.text((column*width+10, row*(height+66)+12), f"{entry['arm'].title()} - repeat {entry['repeat']}", font=font, fill="black")
    draw.text((10, board.height-30), "Same source, model, 2K portrait and style reference. Bottom row adds the compensated layout.", font=font, fill="black")
    board.save(REVIEW / "live-comparison.jpg", quality=95)

    # Identical frame-relative windows, displayed at native pixels: no sharpening
    # or face-dependent crop selection that could conceal weak individual people.
    crop_size = 320
    details = Image.new("RGB", (crop_size*3, (crop_size+52)*len(finished)), "white")
    detail_draw = ImageDraw.Draw(details)
    manifest = []
    for row, entry in enumerate(finished):
        with Image.open(entry["file"]) as image:
            for column, (label, x, y) in enumerate((("Forehead / facial area", .50, .29),
                                                  ("Central facial area", .50, .40),
                                                  ("Clothing / torso", .50, .74))):
                left, top = round(x*image.width-crop_size/2), round(y*image.height-crop_size/2)
                box = (left, top, left+crop_size, top+crop_size)
                details.paste(image.crop(box), (column*crop_size, row*(crop_size+52)+48))
                detail_draw.text((column*crop_size+6, row*(crop_size+52)+8),
                                 f"{entry['number']} {entry['arm']} R{entry['repeat']}: {label}", font=detail_font, fill="black")
                manifest.append({"file": entry["file"], "label": label, "crop": box})
    details.save(REVIEW / "live-native-details.jpg", quality=95)
    (REVIEW / "detail-crops.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"Reviewed {len(finished)} completed images; contact sheet and native crops saved to {REVIEW}")


if __name__ == "__main__":
    review()
