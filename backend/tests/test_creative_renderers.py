from hashlib import sha256
from io import BytesIO
from uuid import UUID

import pytest
from PIL import Image, ImageChops, ImageDraw

from app.creative_renderers import ARTWORK, CATALOG, NEW_YEAR_PHOTO_BOXES, detail_regions, render, station_portrait_layers

SEED = UUID(int=12)


def sample(size, *, orientation=None, textured=True):
    with Image.new("RGB", size, "#2d414d") as image, BytesIO() as buffer:
        w, h = size
        if textured:
            draw = ImageDraw.Draw(image)
            draw.ellipse((w // 4, h // 12, w * 3 // 4, h - 2), fill="#d6aa81")
            draw.rectangle((w // 18, h // 8, w // 3, h // 3), fill="#24abd1")
            draw.line((5, h - 5, w - 5, 5), fill="#334844", width=6)
        exif = image.getexif()
        exif[270] = "Private fixture metadata"
        if orientation:
            exif[274] = orientation
        image.save(buffer, "JPEG", exif=exif)
        return buffer.getvalue()


def test_classic_filter_matches_prior_preview_bytes():
    with Image.new("RGB", (480, 320), "#2d414d") as source, BytesIO() as output:
        draw = ImageDraw.Draw(source)
        draw.ellipse((104, 30, 360, 318), fill="#d6aa81")
        draw.rectangle((27, 39, 170, 120), fill="#24abd1")
        draw.line((5, 300, 410, 5), fill="#334844", width=7)
        exif = source.getexif()
        exif[274] = 6
        exif[270] = "Private test metadata"
        source.save(output, format="JPEG", exif=exif)
        result = render("classic-filter", 1, output.getvalue(), SEED)
    assert sha256(result).hexdigest() == "636612c8ad877522170ed334398f74500a86d176fca3a6397d728c7757d9c524"
    with Image.open(BytesIO(result)) as image:
        assert image.size == (320, 480)
        assert not image.getexif()


@pytest.mark.parametrize(("size", "orientation", "portrait"), [
    ((540, 360), None, False), ((350, 620), None, True), ((640, 400), 8, True), ((24, 24), None, False),
])
def test_compositions_fit_photo_paper_and_strip_camera_metadata(size, orientation, portrait):
    original = sample(size, orientation=orientation, textured=size != (24, 24))
    variants = [render(name, recipe.version, original, SEED) for name, recipe in CATALOG.items()]
    assert len(set(variants)) == len(CATALOG)
    for name, jpeg in zip(CATALOG, variants, strict=True):
        with Image.open(BytesIO(jpeg)) as image:
            image.load()
            assert image.mode == "RGB"
            assert not image.getexif()
            if name != "classic-filter":
                vertical = ((name == "portrait-atlas" and portrait)
                            or (CATALOG[name].category == "frame" and name.endswith("-portrait")))
                if name == "hazar-station-portrait":
                    expected = (1056, 1429)
                elif CATALOG[name].category in ("new-year-frame", "birthday-frame", "mixed-frame"):
                    with Image.open(ARTWORK / f"{name}.png") as artwork:
                        expected = artwork.size
                else:
                    expected = (1200, 1800) if vertical else (1800, 1200)
                assert image.size == expected and image.info["dpi"] == (300, 300)


@pytest.mark.parametrize("name", [name for name, recipe in CATALOG.items() if recipe.category == "frame"])
def test_hazar_frame_shows_the_original_color_through_its_window(name):
    with Image.open(ARTWORK / f"{name}.png") as artwork, artwork.getchannel("A") as alpha:
        w, h = artwork.size
        with alpha.crop((w * 2 // 5, h * 2 // 5, w * 3 // 5, h * 3 // 5)) as center:
            assert center.getextrema()[1] <= 1
    original = sample((720, 480), textured=False)
    with Image.open(BytesIO(render(name, CATALOG[name].version, original, SEED))) as photo:
        pixel = photo.getpixel((photo.width // 2, photo.height // 2))
        assert all(abs(actual - expected) < 4 for actual, expected in zip(pixel, (45, 65, 77), strict=True))
        with photo.crop((0, photo.height * 9 // 10, photo.width, photo.height)) as footer:
            assert any(high - low > 32 for low, high in footer.getextrema())


@pytest.mark.parametrize("name", [name for name, recipe in CATALOG.items() if recipe.category == "new-year-frame"])
def test_new_year_frame_fills_the_opening_and_preserves_the_artwork(name):
    original = sample((720, 480), textured=False)
    with (Image.open(ARTWORK / f"{name}.png") as artwork,
          Image.open(BytesIO(render(name, CATALOG[name].version, original, SEED))) as photo):
        w, h = artwork.size
        assert photo.size == artwork.size
        left, top, right, bottom = NEW_YEAR_PHOTO_BOXES.get(name, (0, 0, w, h))
        width, height = right - left, bottom - top
        with photo.crop((left + width * 2 // 5, top + height * 2 // 5,
                         left + width * 3 // 5, top + height * 3 // 5)) as window:
            expected = (45, 65, 77)
            assert all(abs(value - channel) <= 4 for pair, channel in zip(window.getextrema(), expected, strict=True)
                       for value in pair)
        for x, y in ((w // 2, h // 16), (w // 2, h * 15 // 16), (w * 4 // 5, h * 15 // 16)):
            source = artwork.getpixel((x, y))
            if artwork.mode == "RGB" or source[3] >= 250:
                assert all(abs(actual - reference) <= 16
                           for actual, reference in zip(photo.getpixel((x, y)), source[:3], strict=True))


def test_colorful_2027_removes_black_opening_but_preserves_white_and_decorations():
    with Image.open(ARTWORK / "new-year-colorful-2027-portrait.png") as artwork:
        assert artwork.size == (1023, 1538)
        with (artwork.getchannel("A") as alpha, artwork.getchannel("R") as red,
              artwork.getchannel("G") as green, artwork.getchannel("B") as blue,
              ImageChops.darker(red, green) as warm, ImageChops.darker(warm, blue) as lightest,
              lightest.point(lambda value: 255 if value >= 200 else 0) as whites,
              ImageChops.invert(alpha) as holes, ImageChops.multiply(whites, holes) as removed_white):
            assert whites.getbbox() is not None
            assert removed_white.getbbox() is None
        assert artwork.getpixel((512, 768))[3] == 0
        # White header, fireworks backdrop, pale outer corner and bright artwork.
        for position in ((512, 150), (512, 250), (980, 30), (100, 100), (512, 350)):
            assert artwork.getpixel(position)[3] == 255
        assert artwork.getpixel((512, 0))[3] == 255


def test_colorful_landscape_preserves_original_pixels_and_only_two_transparent_openings():
    with Image.open(ARTWORK / "new-year-colorful-2027-landscape.png") as artwork:
        assert artwork.mode == "RGBA" and artwork.size == (1536, 1024)
        with artwork.convert("RGB") as rgb:
            assert sha256(rgb.tobytes()).hexdigest() == "7f28cac310fb46bacb0c986564ec6d9315c5c11a0cefd0de687954f8c2b112f9"
        with artwork.getchannel("A") as alpha, ImageChops.invert(alpha) as transparency:
            # All non-opaque pixels must belong to the central window or the small bottom gap.
            with transparency.point(lambda value: 255 if value else 0) as regions:
                for seed in ((768, 512), (768, 930)):
                    assert regions.getpixel(seed) == 255
                    ImageDraw.floodfill(regions, seed, 128)
                with regions.point(lambda value: 255 if value == 255 else 0) as unexpected:
                    assert unexpected.getbbox() is None
            with transparency.copy() as exterior:
                exterior.paste(0, (226, 154, 1364, 852))
                exterior.paste(0, (555, 912, 928, 994))
                assert exterior.getbbox() is None
            for point in ((768, 512), (600, 450), (1000, 450), (768, 925), (700, 945)):
                assert alpha.getpixel(point) == 0
            with alpha.crop((615, 800, 930, 905)) as numerals:
                assert numerals.getextrema() == (255, 255)
            # Header/exterior whites, ornament zigzag, tree ornaments, numerals, and orange hill.
            for point in ((768, 80), (500, 100), (1200, 100), (50, 600), (1500, 600),
                          (90, 265), (278, 685), (267, 789), (324, 795), (225, 854),
                          (353, 899), (1317, 706), (1288, 782), (1290, 855),
                          (820, 850), (768, 960)):
                assert alpha.getpixel(point) == 255
            with (artwork.getchannel("R") as red, artwork.getchannel("G") as green,
                  artwork.getchannel("B") as blue, ImageChops.lighter(red, green) as warm,
                  ImageChops.lighter(warm, blue) as peak, ImageChops.darker(red, green) as cool,
                  ImageChops.darker(cool, blue) as low, ImageChops.subtract(peak, low) as saturation,
                  saturation.point(lambda value: 255 if value > 20 else 0) as colored,
                  ImageChops.multiply(colored, transparency) as damaged):
                assert damaged.getbbox() is None


def test_colorful_landscape_places_the_photo_behind_both_openings():
    name = "new-year-colorful-2027-landscape"
    with Image.new("RGB", (1536, 1024), (45, 65, 77)) as source, BytesIO() as jpeg:
        source.save(jpeg, "JPEG")
        with Image.open(BytesIO(render(name, CATALOG[name].version, jpeg.getvalue(), SEED))) as photo:
            assert photo.size == (1536, 1024)
            for point in ((768, 512), (768, 925), (700, 945)):
                assert all(abs(actual - expected) <= 4 for actual, expected in
                           zip(photo.getpixel(point), (45, 65, 77), strict=True))
            assert min(photo.getpixel((768, 80))) >= 235


@pytest.mark.parametrize(("name", "original_rgb", "protected", "clear"), [
    ("new-year-new-horizons-portrait", "27c5758102504c20b081a2c5fdacfd45c891c1dfdd15fb3617b337dc3c72df6e",
     ((512, 100), (512, 200), (104, 440), (250, 335), (860, 250), (680, 182),
      (75, 691), (978, 51), (911, 1360), (300, 1210), (512, 1450)),
     ((512, 768), (512, 512), (300, 700), (750, 700), (512, 1100))),
    ("new-year-sunrise-journey-portrait", "4ad5d9025e14a569afb79a8bcaa47a58ea0a6ab90fd598779f2eb0a9a7aa4d5e",
     ((512, 100), (590, 270), (100, 150), (50, 470), (60, 720), (500, 1450),
      (865, 1065), (900, 1166), (844, 1260), (512, 1100), (512, 1220), (900, 660)),
     ((512, 768), (512, 512), (300, 700), (750, 700))),
])
def test_new_portrait_openings_preserve_source_pixels_and_decorative_whites(name, original_rgb, protected, clear):
    with Image.open(ARTWORK / f"{name}.png") as artwork:
        assert artwork.mode == "RGBA" and artwork.size == (1024, 1536)
        with artwork.convert("RGB") as rgb:
            assert sha256(rgb.tobytes()).hexdigest() == original_rgb
        with artwork.getchannel("A") as alpha, ImageChops.invert(alpha) as holes:
            box = NEW_YEAR_PHOTO_BOXES[name]
            assert holes.getbbox() == box
            for point in protected:
                assert alpha.getpixel(point) == 255
            for point in clear:
                assert alpha.getpixel(point) == 0
            with alpha.point(lambda value: 255 if value < 255 else 0) as regions:
                ImageDraw.floodfill(regions, (512, 768), 128)
                with regions.point(lambda value: 255 if value == 255 else 0) as unexpected:
                    assert unexpected.getbbox() is None
            with alpha.crop((0, 0, 1024, box[1])) as header, alpha.crop((0, box[3], 1024, 1536)) as footer:
                assert header.getextrema() == footer.getextrema() == (255, 255)


@pytest.mark.parametrize("name", NEW_YEAR_PHOTO_BOXES)
def test_offset_new_year_window_keeps_the_subject_centered_and_preserves_decorations(name):
    with Image.new("RGB", (800, 800), "#2d414d") as source, BytesIO() as jpeg:
        ImageDraw.Draw(source).ellipse((300, 300, 500, 500), fill="#ef7144")
        source.save(jpeg, "JPEG")
        with (Image.open(ARTWORK / f"{name}.png") as artwork,
              Image.open(BytesIO(render(name, CATALOG[name].version, jpeg.getvalue(), SEED))) as photo):
            left, top, right, bottom = NEW_YEAR_PHOTO_BOXES[name]
            center = ((left + right) // 2, (top + bottom) // 2)
            assert artwork.getpixel(center)[3] <= 1
            assert all(abs(actual - expected) <= 4
                       for actual, expected in zip(photo.getpixel(center), (239, 113, 68), strict=True))
            width, height = artwork.size
            for position in ((width // 16, height // 16), (width // 2, height // 16),
                             (width // 16, height * 15 // 16), (width * 15 // 16, height * 15 // 16)):
                assert artwork.getpixel(position)[3] >= 250


@pytest.mark.parametrize("background", [(45, 65, 77), (180, 140, 100)])
@pytest.mark.parametrize(("name", "glow"), [
    ("new-year-cozy-winter-landscape", {
        (810, 170): (217, 214, 211, 166),
        (790, 210): (239, 238, 236, 120),
        (770, 400): (232, 230, 228, 81),
        (1400, 500): (227, 224, 223, 31),
        (1086, 850): (241, 239, 237, 43),
    }),
    ("new-year-pine-cones-portrait", {
        (130, 700): (108, 183, 255, 160),
        (150, 700): (102, 181, 255, 107),
        (180, 700): (81, 168, 255, 44),
        (220, 700): (39, 137, 255, 13),
        (512, 350): (103, 179, 255, 158),
        (512, 400): (72, 163, 255, 39),
    }),
    ("new-year-fireworks-portrait", {
        (512, 250): (236, 109, 38, 0),
        (448, 20): (56, 120, 230, 4),
        (566, 20): (231, 102, 142, 171),
        (700, 100): (199, 106, 99, 1),
        (600, 150): (177, 94, 100, 2),
        (512, 96): (1, 109, 236, 252),
    }),
])
def test_new_year_frame_retains_its_translucent_inner_glow(name, glow, background):
    # Native RGBA values at the rounded corners, inner sides and lower edge.
    # The glow must blend with the photograph rather than become a hard cutout.
    with Image.new("RGB", (800, 800), background) as original, BytesIO() as jpeg:
        original.save(jpeg, "JPEG", quality=100, subsampling=0)
        with (Image.open(BytesIO(jpeg.getvalue())) as decoded,
              Image.open(ARTWORK / f"{name}.png") as artwork,
              Image.open(BytesIO(render(name, CATALOG[name].version, jpeg.getvalue(), SEED))) as photo):
            source = decoded.getpixel((0, 0))
            for position, rgba in glow.items():
                assert artwork.getpixel(position) == rgba
                expected = tuple(round(channel * rgba[3] / 255 + base * (1 - rgba[3] / 255))
                                 for channel, base in zip(rgba[:3], source, strict=True))
                assert all(abs(actual - reference) <= 4
                           for actual, reference in zip(photo.getpixel(position), expected, strict=True))


def test_vertical_station_cleans_only_the_faint_exterior_fringe():
    with Image.open(ARTWORK / "hazar-station-portrait.png") as source:
        artwork, opening = station_portrait_layers(source)
        with (artwork, opening, source.convert("RGB") as before, artwork.convert("RGB") as after,
              source.getchannel("A") as original_alpha, artwork.getchannel("A") as cleaned_alpha):
            assert artwork.size == source.size
            assert ImageChops.difference(before, after).getbbox() is None
            with ImageChops.difference(original_alpha, cleaned_alpha) as removed:
                assert 0 < removed.getextrema()[1] < 64
            assert cleaned_alpha.getbbox()[1] > original_alpha.getbbox()[1]
            assert cleaned_alpha.getbbox()[3] < original_alpha.getbbox()[3]
            assert opening.getpixel((145, 700)) == opening.getpixel((940, 700)) == 255
            assert opening.getpixel((100, 700)) == opening.getpixel((990, 700)) == 0
            assert cleaned_alpha.getpixel((source.width // 2, source.height // 2)) == 0


def test_vertical_station_canvas_stops_at_the_artwork_bounds():
    original = sample((720, 480), textured=False)
    name = "hazar-station-portrait"
    with Image.open(BytesIO(render(name, CATALOG[name].version, original, SEED))) as photo:
        assert photo.size == (1056, 1429)
        for box in ((8, 450, 16, 1000), (1040, 450, 1048, 1000)):
            with photo.crop(box) as outside:
                assert outside.getextrema() == ((255, 255),) * 3
        for box in ((0, 0, photo.width, 12), (0, photo.height - 12, photo.width, photo.height)):
            with photo.crop(box) as edge:
                assert edge.getextrema()[0][0] < 240


def test_detail_crops_are_distinct_and_inside_original():
    with Image.open(BytesIO(sample((301, 506)))) as image:
        boxes = detail_regions(image, (538, 508))
        assert len(set(boxes)) == 2
        assert all(0 <= x0 < x1 <= image.width and 0 <= y0 < y1 <= image.height for x0, y0, x1, y1 in boxes)


def test_parallel_changes_real_detail_and_film_grain_is_repeatable():
    original = sample((320, 480))
    parallel = render("parallel-portrait", CATALOG["parallel-portrait"].version, original, SEED)
    with Image.open(BytesIO(parallel)) as image:
        with image.crop((68, 200, 848, 916)) as left, image.crop((902, 200, 1682, 916)) as right:
            assert ImageChops.difference(left, right).getbbox() == (0, 0, 780, 716)
    first = render("film-frame", CATALOG["film-frame"].version, original, SEED)
    assert first == render("film-frame", CATALOG["film-frame"].version, original, SEED)
    assert first != render("film-frame", CATALOG["film-frame"].version, original, UUID(int=3))
