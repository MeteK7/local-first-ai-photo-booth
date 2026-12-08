from io import BytesIO
from uuid import UUID
import pytest
from PIL import Image
from app.mixed_single import PAINT_LAYOUTS, ARTWORK
from app.creative_renderers import CATALOG, render, frame_preview

@pytest.mark.parametrize("layout", PAINT_LAYOUTS)
def test_paint_photo_canvas_and_original_interface_are_preserved(layout):
    size, (left, top, right, bottom) = PAINT_LAYOUTS[layout]
    path=ARTWORK/f"{layout}.png"
    original=path.read_bytes()
    color=(31,150,215)
    with Image.new("RGB",(720,1080),color) as photo, BytesIO() as stream:
        photo.save(stream,"JPEG"); jpeg=stream.getvalue()
    recipe=CATALOG[layout]
    assert recipe.category=="mixed-frame" and recipe.frame_size==size
    with Image.open(BytesIO(render(layout,recipe.version,jpeg,UUID(int=1)))) as result, Image.open(path) as art:
        assert result.size==size and result.info["dpi"]==(300,300)
        assert not result.getexif()
        actual=result.getpixel(((left+right)//2,(top+bottom)//2))
        assert max(abs(a-b) for a,b in zip(actual,color))<5
        for point in [(20,20),(30,100),(35,200),(35,size[1]-35),(size[0]-25,size[1]//2),(300,size[1]-120)]:
            assert max(abs(a-b) for a,b in zip(result.getpixel(point),art.getpixel(point)))<25
    assert path.read_bytes()==original
    with Image.open(BytesIO(frame_preview(layout))) as preview:
        assert max(preview.size)==360
