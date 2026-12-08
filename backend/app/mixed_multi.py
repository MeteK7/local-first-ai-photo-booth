"""Mixed collection: four-photo comic poster with preserved foreground artwork."""
from contextlib import ExitStack
from functools import lru_cache
from pathlib import Path
from PIL import Image, ImageOps
from app.composition import compose
from app.filmstrip import print_jpeg
from app.new_year_multi import PhotoWindow, _upright, window_mask

ARTWORK = Path(__file__).parent / "assets"
PRINT_SIZE = (1200, 1800)
PREVIEW_SIZE = (480, 720)
# Capture order: upper left, upper right, lower left, lower right.
WINDOWS = (
    ((19, 531), (449, 432), (445, 673), (19, 732)),
    ((479, 336), (1006, 278), (1006, 988), (464, 1054)),
    ((19, 767), (440, 701), (420, 1515), (19, 1515)),
    ((468, 1084), (1006, 1023), (1006, 1292), (454, 1371)),
)

def render_mixed(sources, *, preview=False):
    if len(sources) != 4:
        raise ValueError("Comic Heroes requires four photographs")
    with Image.open(ARTWORK / "mixed-comic-heroes.png") as overlay, ExitStack() as stack:
        canvas = stack.enter_context(Image.new("RGB", overlay.size, "white"))
        for index, corners in enumerate(WINDOWS):
            tile_size, _, to_tile = _upright(corners)
            source = sources[index]
            photo = stack.enter_context(Image.open(source) if isinstance(source, Path) else source.copy())
            upright = stack.enter_context(ImageOps.exif_transpose(photo))
            mask = stack.enter_context(window_mask(PhotoWindow(index, corners), overlay.size))
            tile = stack.enter_context(compose(upright, tile_size))
            fitted = stack.enter_context(tile.transform(overlay.size, Image.Transform.AFFINE, to_tile, Image.Resampling.BICUBIC))
            canvas.paste(fitted, (0, 0), mask)
        with overlay.getchannel("A") as alpha, alpha.point(lambda v: 255 if v >= 200 else 0) as clean_alpha:
            canvas.paste(overlay, (0, 0), clean_alpha)
        with canvas.resize(PREVIEW_SIZE if preview else PRINT_SIZE, Image.Resampling.LANCZOS) as output:
            return print_jpeg(output)

@lru_cache(maxsize=1)
def mixed_preview():
    with Image.open(ARTWORK / "motion-study-sample.jpg") as sample, ExitStack() as stack:
        width, height = sample.width // 3, sample.height // 2
        sources = [stack.enter_context(sample.crop(((i % 3)*width, (i // 3)*height, (i % 3 + 1)*width, (i // 3 + 1)*height))) for i in range(4)]
        return render_mixed(sources, preview=True)
