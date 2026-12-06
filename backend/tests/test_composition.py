from io import BytesIO
from uuid import UUID

import numpy as np
import pytest
from PIL import Image, ImageDraw, ImageOps

from app import composition
from app.creative_renderers import ARTWORK, CATALOG, render


@pytest.mark.parametrize("photo,opening", [
    ((512, 288), (736, 380)), ((510, 340), (752, 438)),
    ((288, 512), (340, 480)), ((340, 510), (360, 540)),
    ((512, 512), (340, 480)), ((512, 288), (290, 480)), ((288, 512), (500, 300)),
])
def test_background_can_be_cropped_but_not_stretched_or_padded(photo, opening):
    with Image.new("RGB", photo, "teal") as source:
        x, y = (v // 2 for v in photo)
        ImageDraw.Draw(source).ellipse((x - 40, y - 40, x + 40, y + 40), fill="white")
        with composition.compose(source, opening) as result:
            pixels = np.asarray(result)
            assert np.all(pixels[[0, -1], :, 1] >= 120)
            assert np.all(pixels[:, [0, -1], 1] >= 120)
            ys, xs = np.where(pixels[:, :, 0] > 180)
            assert abs(int(np.ptp(ys)) - int(np.ptp(xs))) <= 2


def test_obstructed_face_moves_into_clear_opening_without_reducing_scale(monkeypatch):
    subject = composition.Subjects(((.68, .32, .10, .18),), np.zeros((12, 12)))
    monkeypatch.setattr(composition, "analyze", lambda _: subject)
    with Image.new("RGB", (800, 400), "teal") as source, Image.new("L", (400, 400), 255) as mask:
        mask.paste(0, (265, 0, 400, 240))
        source.paste("white", (544, 128, 624, 200))
        with composition.compose(source, mask.size, mask) as result:
            pixels = np.asarray(result)
            assert pixels[:, :, 1].min() >= 120
            assert np.count_nonzero((pixels[:, :, 0] > 180) & (np.asarray(mask) > 0)) >= 79 * 71


def test_new_horizons_retains_three_widely_separated_people():
    name = "new-year-new-horizons-portrait"
    with Image.open(ARTWORK / "motion-study-sample.jpg") as sample, Image.new("RGB", (840, 288)) as group:
        for i in range(3):
            group.paste(sample.crop((512*i + 116, 0, 512*i + 396, 288)), (280*i, 0))
        assert len(composition.analyze(group).faces) == 3
        stream = BytesIO()
        group.save(stream, "JPEG", quality=96)
        with Image.open(BytesIO(render(name, CATALOG[name].version, stream.getvalue(), UUID(int=1)))) as result:
            assert len(composition.analyze(result).faces) >= 3


def test_no_detector_still_finds_off_center_detail(monkeypatch):
    monkeypatch.setattr(composition, "cv2", None)
    with Image.new("RGB", (640, 320), "#414141") as image:
        for x in range(505, 570, 6):
            image.paste("#777777", (x, 120, x + 3, 200))
        with composition.compose(image, (190, 320)) as result:
            assert np.count_nonzero(np.asarray(result)[:, :, 0] > 100) > 2200


@pytest.mark.parametrize("name,box", [
    ("new-year-fireworks-portrait", (101, 0, 389, 512)),
    ("new-year-colorful-2027-portrait", (101, 0, 389, 512)),
    ("hazar-station-landscape", (0, 0, 512, 288)),
    ("hazar-travel-landscape", (0, 0, 512, 288)),
])
def test_matching_orientations_fill_the_visible_opening_and_keep_a_face(name, box):
    with (Image.open(ARTWORK / "motion-study-sample.jpg") as sample, sample.crop(box) as source,
          Image.open(ARTWORK / f"{name}.png") as art, ImageOps.invert(art.getchannel("A")) as opening,
          composition.compose(source, art.size, opening, paper="#ff00ff") as result):
        matte = np.all(np.asarray(result) == (255, 0, 255), axis=2)
        assert not np.any(matte & (np.asarray(opening) > 16))
        result.paste(art, mask=art.getchannel("A"))
        assert len(composition.analyze(result).faces) == 1
