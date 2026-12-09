from io import BytesIO
from uuid import UUID
import pytest
from PIL import Image
from app.birthday_single import DESIGNS
from app.creative_renderers import CATALOG, render, frame_preview

@pytest.mark.parametrize("design", DESIGNS)
def test_single_birthday_fills_opening_and_preserves_original(design, tmp_path):
    color=(45,155,205)
    with Image.new("RGB",(1000,1400),color) as photo, BytesIO() as source:
        photo.save(source,"JPEG")
        original=source.getvalue()
    source_path = tmp_path / "original.jpg"
    source_path.write_bytes(original)
    recipe=CATALOG[design]
    assert recipe.category == "birthday-frame"
    assert recipe.frame_size == DESIGNS[design]
    with Image.open(BytesIO(render(design,recipe.version,original,UUID(int=1)))) as output:
        assert output.size == DESIGNS[design]
        assert output.info["dpi"] == (300,300)
        pixel=output.getpixel((output.width//2,output.height//2))
        assert max(abs(a-b) for a,b in zip(pixel,color)) < 5
        # Decorative outer corner is retained rather than painted with the photo.
        assert output.getpixel((5,5)) != pixel
    assert source_path.read_bytes() == original
    with Image.open(BytesIO(frame_preview(design))) as preview:
        assert max(preview.size) == 360


@pytest.mark.parametrize("design", DESIGNS)
def test_personalized_name_is_baked_into_saved_jpeg(design):
    with Image.new("RGB", (800,600), "#55aacc") as image, BytesIO() as data:
        image.save(data,"JPEG")
        jpeg=data.getvalue()
    recipe=CATALOG[design]
    blank=render(design,recipe.version,jpeg,UUID(int=1))
    personalized=render(design,recipe.version,jpeg,UUID(int=1),name="İpek Şule")
    assert personalized != blank
    assert personalized == render(design,recipe.version,jpeg,UUID(int=1),name="  İpek  Şule  ")
