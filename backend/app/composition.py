"""Compose an oriented RGB photograph through a measured aperture, in print coordinates."""

from collections import OrderedDict
from dataclasses import dataclass
from functools import lru_cache
from hashlib import blake2b
from pathlib import Path
from threading import Lock

import numpy as np
from PIL import Image, ImageDraw

try:
    import cv2
except (ImportError, OSError):
    cv2 = None


@dataclass(frozen=True)
class Subjects:
    # Coordinates are fractions of the oriented original. Keep no customer pixels.
    faces: tuple
    interest: np.ndarray


_cache = OrderedDict()
_lock = Lock()


def mark_interior(mask: Image.Image) -> None:
    """Mark the center-connected opening without walking millions of pixels in Python."""
    seed = mask.width // 2, mask.height // 2
    if cv2 is None:
        ImageDraw.floodfill(mask, seed, 128)
        return
    pixels = np.array(mask)
    cv2.floodFill(pixels, None, seed, 128, flags=4)
    with Image.fromarray(pixels) as marked:
        mask.paste(marked)


@lru_cache(maxsize=1)
def _detector():
    model = Path(__file__).with_name("assets") / "yunet.onnx"
    if cv2 is None or not model.is_file():
        return None
    return cv2.FaceDetectorYN.create(str(model), "", (320, 320), score_threshold=.7)


def _faces(sample):
    if cv2 is None or min(sample.size) < 32:
        return ()
    try:
        detector = _detector()
        if detector is None:
            return ()
        detector.setInputSize(sample.size)
        _, rows = detector.detect(cv2.cvtColor(np.asarray(sample), cv2.COLOR_RGB2BGR))
    except (cv2.error, AttributeError, OSError):
        return ()
    if rows is None:
        return ()
    width, height = sample.size
    return tuple((float(x) / width, float(y) / height, float(w) / width, float(h) / height)
                 for x, y, w, h, *_ in rows if min(w, h) > 0)


def analyze(image):
    # YuNet's input size is mutable. Serialize inference and share measurements across designs.
    factor = min(1, 768 / max(image.size))
    size = tuple(max(1, round(n * factor)) for n in image.size)
    with image.resize(size, Image.Resampling.BILINEAR) as sample:
        key = sample.size, blake2b(sample.tobytes(), digest_size=16).digest()
        with _lock:
            if key in _cache:
                _cache.move_to_end(key)
                return _cache[key]
            with sample.resize((96, 96), Image.Resampling.BILINEAR) as small:
                pixels = np.asarray(small, dtype=float)
            # Local texture plus colour contrast with the background, pooled into regions.
            dy, dx = np.gradient(pixels, axis=(0, 1))
            edges = np.hypot(dx, dy).mean(axis=2)
            contrast = np.abs(pixels - np.median(pixels, axis=(0, 1))).mean(axis=2)
            energy = (edges + .12 * contrast).reshape(12, 8, 12, 8).mean(axis=(1, 3))
            weights = np.maximum(energy - np.median(energy), 0)
            result = Subjects(_faces(sample), weights / max(weights.sum(), 1))
            _cache[key] = result
            if len(_cache) > 96:
                _cache.popitem(last=False)
            return result


@lru_cache(maxsize=128)
def _geometry(data, size):
    visible = np.frombuffer(data, dtype=np.uint8).reshape(size[::-1]) / 255
    y, x = np.indices(visible.shape) + .5
    mass = visible.sum()
    if not mass:
        visible.fill(1)
        mass = visible.size
    center = ((x * visible).sum() / mass, (y * visible).sum() / mass)
    integral = np.pad(visible.cumsum(0).cumsum(1), ((1, 0), (1, 0)))
    return integral, center


def _placement(size, bounds, subjects, mask):
    """Search in aperture-local coordinates. Exhaust filled crops before allowing gaps."""
    iw, ih = size
    l, t, r, b = bounds
    width, height = r - l, b - t
    unit = 160 / max(width, height)
    w, h = max(1, round(width * unit)), max(1, round(height * unit))
    if mask is None:
        data = bytes([255]) * (w * h)
    else:
        with mask.resize((w, h), Image.Resampling.BOX, box=bounds) as reduced:
            data = reduced.tobytes()
    integral, (cx, cy) = _geometry(data, (w, h))
    fill = max(width / iw, height / ih)
    faces = subjects.faces

    def visibility(x, y, right, bottom):
        # Clipping affects the numerator only, so an off-print head counts as lost.
        x0, y0 = np.rint(x).astype(int), np.rint(y).astype(int)
        x1 = np.maximum(x0 + 1, np.rint(right).astype(int))
        y1 = np.maximum(y0 + 1, np.rint(bottom).astype(int))
        area = (x1 - x0) * (y1 - y0)
        x0, x1 = x0.clip(0, w), x1.clip(0, w)
        y0, y1 = y0.clip(0, h), y1.clip(0, h)
        return (integral[y1, x1] - integral[y1, x0] - integral[y0, x1] + integral[y0, x0]) / area

    def offsets(extent, span, relaxed):
        if relaxed:
            return np.linspace(min(0, extent - span), max(0, extent - span), 39)
        return np.linspace(extent - span, 0, 25) if span > extent + .001 else np.array([0.])

    def search(scale, relaxed=False):
        sw, sh = iw * scale * w / width, ih * scale * h / height
        x, y = np.meshgrid(offsets(w, sw, relaxed), offsets(h, sh, relaxed))
        center = ((x + sw / 2 - cx) / sw) ** 2 + ((y + sh / 2 - cy) / sh) ** 2
        score = -center
        safe = np.ones_like(x)
        intact = np.ones_like(x, dtype=bool)
        if faces:
            for fx, fy, fw, fh in faces:
                def region(left, top, right, bottom):
                    return visibility(x + max(0, fx + left * fw) * sw, y + max(0, fy + top * fh) * sh,
                                      x + min(1, fx + right * fw) * sw, y + min(1, fy + bottom * fh) * sh)

                face = region(0, 0, 1, 1)
                head = region(-.38, -.53, 1.38, 1.12)
                crown = region(-.16, -.46, 1.16, -.08)
                chest = region(-.85, 1, 1.85, 3.3)
                body = region(-.65, 1, 1.65, 7.5)
                # An unobstructed face is a feasibility requirement. Do not let a
                # preference for showing more torso outweigh a feasible filled crop.
                intact &= (face >= .97) & (head >= .80)
                safe = np.minimum(safe, np.minimum(face, head + .16))
                dx = (x + (fx + fw / 2) * sw - cx) / w
                # Balance space above the hair against the amount of body actually in shot.
                below = min(3 * fh, max(0, 1 - fy - fh))
                dy = (y + (fy + fh / 2 + below * .25) * sh - cy) / h
                score = score + (5 * head + 8 * crown + 2 * chest + body - 3 * dx**2 - 4 * dy**2) / len(faces)
            score += 35 * np.minimum(safe, .98) + 100 * intact
        else:
            # Rank the remaining crop axis by the visibility of salient scene regions.
            for j, i in zip(*subjects.interest.nonzero()):
                score += subjects.interest[j, i] * visibility(
                    x + sw * i / 12, y + sh * j / 12, x + sw * (i + 1) / 12, y + sh * (j + 1) / 12)
        if relaxed:
            covered = visibility(x, y, x + sw, y + sh) * sw * sh / integral[-1, -1]
            score += 6 * covered + 2 * scale / fill
        else:
            score -= np.log(scale / fill) * (1 + np.log1p(fill))
        index = np.unravel_index(score.argmax(), score.shape)
        placement = (scale, l + x[index] * width / w, t + y[index] * height / h)
        return score[index], safe[index], placement

    best = search(fill)
    if not faces:
        return best[2]
    # Beyond the span of the group no translation can retain everyone's head.
    span_x = max(x + fw for x, y, fw, fh in faces) - min(x for x, y, fw, fh in faces)
    span_y = max(y + fh for x, y, fw, fh in faces) - min(y for x, y, fw, fh in faces)
    limit = min(width / (iw * span_x), height / (ih * span_y))
    if limit > fill:
        # Sample most densely near full coverage where a small shift can
        # clear lettering without sacrificing the shoulders.
        for zoom in fill + (limit - fill) * np.linspace(0, 1, 16)[1:]**2:
            trial = search(zoom)
            if trial[0] > best[0]:
                best = trial
    if best[1] >= .96:
        return best[2]

    # The opening really conflicts with the group. Seek the largest unobstructed
    # placement, penalizing exposed paper. Allow shifting away from ornaments.
    start = min(fill, limit)
    for scale in np.geomspace(start, min(width / iw, height / ih) / 2, 32):
        trial = search(scale, relaxed=True)
        if trial[1] >= .98:
            return trial[2]
        if trial[1] > best[1] + .02:
            best = trial
    return best[2]


def compose(image: Image.Image, size: tuple[int, int], mask: Image.Image | None = None,
            *, paper="#0c1d3f", rule=None) -> Image.Image:
    """Render directly from source pixels, never from the analysis thumbnail."""
    bounds = (0, 0, *size)
    if mask is not None:
        with mask.point([0] * 16 + [255] * 240) as clear:
            bounds = clear.getbbox() or bounds
    scale, x, y = _placement(image.size, bounds, analyze(image), mask)
    width, height = size
    if scale == 1:
        x, y = round(x), round(y)
    left, top = max(0, round(x)), max(0, round(y))
    right, bottom = min(width, round(x + image.width * scale)), min(height, round(y + image.height * scale))
    box = (max(0, (left - x) / scale), max(0, (top - y) / scale),
           min(image.width, (right - x) / scale), min(image.height, (bottom - y) / scale))
    canvas = Image.new("RGB", size, paper)
    if rule and (left > bounds[0] or top > bounds[1] or right < bounds[2] or bottom < bounds[3]):
        stroke = max(1, round(min(size) / 200))
        ImageDraw.Draw(canvas).rectangle((left - stroke, top - stroke, right + stroke - 1, bottom + stroke - 1),
                                         fill=rule)
    with image.resize((right - left, bottom - top), Image.Resampling.LANCZOS, box=box) as crop:
        canvas.paste(crop, (left, top))
    return canvas
