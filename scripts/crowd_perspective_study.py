"""Offline Crowd Portrait layout study. No provider, database, camera or network access.

The rendered people are geometric proxies, not generated photographs. The same
upright geometry is used for the naive and compensated camera views. Only the
flat-ground positions change. Run with --help for the fictional QA sources.
"""

import argparse
from dataclasses import dataclass
from hashlib import sha256
import json
from math import cos, isfinite, radians, sin
from pathlib import Path
import sys

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageOps

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app.composition import analyze
from app.ai_theme_prompts import CROWD_IDENTITY, REFERENCE_ROLES

VERSION = "crowd-perspective-study-v1"
SCENE = """Create a photorealistic photograph of a genuine gathering of fully clothed people standing on one flat, level, pale plaza. The crowd's projected positions, clothing colours and spacing reproduce every source subject, including the exact facial geometry, proportions, expression, head angle and relative arrangement visible in Image 1.

Use a moderately oblique aerial camera, approximately 55 degrees above the ground, with a distant long-lens viewpoint and weak perspective. Keep apparent human scale nearly consistent from the near edge to the far edge, with only small physically natural variation. Show heads, shoulders, clothed torsos and body shapes as well as short natural ground shadows. Do not revert to a fully overhead view or enlarge people in the foreground.

Solve the crowd formation for this camera position: pre-compensate the arrangement on the ground so its projection into the final image matches Image 1. Treat the source portrait as a two-dimensional image-space target, not as a face lying on the ground that the aerial camera should photograph at a new angle. Preserve eye-line tilt, eye separation, eye-to-nose and nose-to-mouth distances, mouth width, jaw outline and the source face's viewing angle. The aerial camera angle must not become the depicted person's face angle. Do not tilt, flatten, widen, shorten or reproject the collective face.

All feet contact the same ground plane. Vary clothing colours and local spacing to recover identity-defining edges and tonal transitions, allocating more samples to eyes, eyebrows, nose, mouth, hairline and silhouette. Keep people at the same physical scale in those regions; do not substitute tiny dots, skin patches or painted details. Use natural, independently varied orientations and irregular spacing, without rows or a tiled grid. Keep heads separate from shoulders, clothing visible and gaps sufficient to read distinct bodies. Avoid excessive overlap and merged masses.

There is no three-dimensional facial relief: no raised nose, sculpted cheeks, recessed eye sockets, facial terrain, giant human body, photographic face underlay, painted ground or continuous skin. Changes of tone come from the gathering and clothing, not changes in terrain height or large face-shaped lighting. Let the formation dissolve into a few scattered people. Use coherent daylight and perspective and keep every source subject within the requested frame. The whole portrait must read immediately; closer inspection must reveal individual clothed people throughout, including the facial regions."""

LAYOUT_ROLE = """ Image 3 is a subject-specific, camera-view layout guide, not another identity or style source. Its simple geometric people are placeholders for fully clothed photorealistic humans. Preserve their projected colour-field boundaries, facial feature positions, silhouette and overall proportions. Replace the placeholders in place, on the same flat ground, using Image 2 only for human detail and photographic material. Do not tilt or perspective-warp Image 3 again: its ground positions have already been compensated for the intended moderately oblique camera. Do not copy the guide's graphic rendering, repeated proxy anatomy or background-segmentation defects. If references disagree, Image 1 controls identity, expression and pose; Image 3 controls projected layout; Image 2 controls only crowd material."""


@dataclass(frozen=True)
class Camera:
    width: int
    height: int
    elevation: float = 55.0  # Above the ground, not from the vertical.
    distance: float = 3000.0
    pixels_per_metre: float = 10.0

    def __post_init__(self):
        if not (self.width > 0 and self.height > 0 and all(isfinite(v) for v in
                (self.elevation, self.distance, self.pixels_per_metre))
                and 0 < self.elevation < 90 and self.distance > 0 and self.pixels_per_metre > 0):
            raise ValueError("Use an oblique camera with positive distance and scale.")

    def project(self, points):
        points = np.asarray(points, dtype=float)
        x, y, z = points[..., 0], points[..., 1], points[..., 2]
        angle = radians(self.elevation)
        depth = self.distance + y * cos(angle) - z * sin(angle)
        if np.any(depth <= 0):
            raise ValueError("Geometry lies behind the camera.")
        focal = self.distance * self.pixels_per_metre
        return np.stack((self.width / 2 + focal * x / depth,
                         self.height / 2 - focal * (y * sin(angle) + z * cos(angle)) / depth), axis=-1)

    def unproject(self, pixels, height=.95):
        """Place the visible torso centre at its target pixel; feet stay at z=0.

        A ground-only inverse omits the upright body's screen-space offset.
        This is a fixed-height plane homography, not a facial depth map.
        """
        pixels = np.asarray(pixels, dtype=float)
        focal = self.distance * self.pixels_per_metre
        p = (pixels[..., 0] - self.width / 2) / focal
        q = (pixels[..., 1] - self.height / 2) / focal
        angle = radians(self.elevation)
        y = (-q * self.distance + q * height * sin(angle) - height * cos(angle)) / (sin(angle) + q * cos(angle))
        x = p * (self.distance + y * cos(angle) - height * sin(angle))
        return np.stack((x, y, np.full_like(x, height)), axis=-1)


def target(source, size):
    """Fit without cropping/stretching; GrabCut is a QA-only foreground estimate."""
    image = ImageOps.exif_transpose(source).convert("RGB")
    sample = image.copy()
    sample.thumbnail((768, 768), Image.Resampling.LANCZOS)
    rgb = np.asarray(sample)
    # These three fictional studio fixtures have neutral backgrounds. Production
    # would need a robust subject mask; this heuristic is deliberately not shipped.
    border = np.concatenate((rgb[:max(1, sample.height // 30), :sample.width // 8].reshape(-1, 3),
                             rgb[:max(1, sample.height // 30), -sample.width // 8:].reshape(-1, 3)))
    background = np.median(border, axis=0)
    difference = np.linalg.norm(rgb.astype(float) - background, axis=-1)
    initial = np.where(difference > 28, cv2.GC_PR_FGD, cv2.GC_PR_BGD).astype("uint8")
    initial[:2, :max(2, sample.width // 8)] = cv2.GC_BGD
    initial[:2, -max(2, sample.width // 8):] = cv2.GC_BGD
    if np.any(initial == cv2.GC_PR_FGD):
        cv2.setRNGSeed(0)
        cv2.grabCut(rgb.copy(), initial, None, np.zeros((1, 65)), np.zeros((1, 65)), 4, cv2.GC_INIT_WITH_MASK)
    alpha = np.isin(initial, (cv2.GC_FGD, cv2.GC_PR_FGD)).astype("uint8") * 255
    # Remove thin border remnants of the studio backdrop, preserving the cropped
    # clothing along the bottom edge. This is specific to the QA fixtures.
    alpha[:3] = 0
    alpha[:, :3] = alpha[:, -3:] = 0
    factor = min(size[0] * .82 / image.width, size[1] * .84 / image.height)
    image = image.resize((round(image.width * factor), round(image.height * factor)), Image.Resampling.LANCZOS)
    mask = Image.fromarray(alpha).resize(image.size, Image.Resampling.NEAREST)
    canvas = Image.new("RGB", size, "#dedbd0")
    visible = Image.new("L", size)
    origin = ((size[0] - image.width) // 2, (size[1] - image.height) // 2)
    canvas.paste(image, origin)
    visible.paste(mask, origin)
    faces = [(origin[0] + x * image.width, origin[1] + y * image.height, w * image.width, h * image.height)
             for x, y, w, h in analyze(image).faces]
    return canvas, np.asarray(visible) / 255.0, faces


def formation(canvas, alpha, faces, seed, spacing=(8.0, 14.0)):
    """Irregular, density-adaptive placement with a screen-space exclusion box."""
    rng = np.random.default_rng(seed)
    rgb = np.asarray(canvas)
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY).astype(float) / 255
    edge = np.hypot(cv2.Sobel(gray, cv2.CV_64F, 1, 0), cv2.Sobel(gray, cv2.CV_64F, 0, 1))
    edge = np.minimum(1, cv2.GaussianBlur(edge, (0, 0), 3) * 5)
    importance = edge.copy()
    for x, y, w, h in faces:
        left, top = max(0, int(x)), max(0, int(y))
        right, bottom = min(canvas.width, int(x+w)), min(canvas.height, int(y+h))
        importance[top:bottom, left:right] = np.maximum(importance[top:bottom, left:right], .7)
    density = alpha * (.50 + .45 * importance)
    # Gaps are generous enough for the 1.7 m upright proxies at 10 px/m.
    gap_x, gap_y = spacing
    buckets, accepted = {}, []
    for x, y, chance in rng.random((canvas.width * canvas.height // 8, 3)):
        x, y = x * (canvas.width - 1), y * (canvas.height - 1)
        if chance > density[int(y), int(x)]:
            continue
        cell = int(x // gap_x), int(y // gap_y)
        if any(abs(x - a) < gap_x and abs(y - b) < gap_y
               for dx in (-1, 0, 1) for dy in (-1, 0, 1)
               for a, b in buckets.get((cell[0] + dx, cell[1] + dy), ())):
            continue
        buckets.setdefault(cell, []).append((x, y))
        accepted.append((x, y))
    points = np.asarray(accepted)
    colours = rgb[points[:, 1].astype(int), points[:, 0].astype(int)]
    return points, colours


def draw_people(camera, ground, colours, seed):
    """Project upright 3D proxies; never warp the final people or their shadows."""
    canvas = Image.new("RGB", (camera.width, camera.height), "#dedbd0")
    draw = ImageDraw.Draw(canvas)
    rng = np.random.default_rng(seed)
    skin = [(175, 124, 91), (114, 77, 57), (215, 173, 134), (142, 99, 72)]
    angles = rng.uniform(0, 2 * np.pi, len(ground))
    # Shadows are projections onto z=0, with a common sunlight direction.
    for x, y, _ in ground:
        a, b = camera.project([(x, y, 0), (x+.65, y-.42, 0)])
        draw.line([tuple(a), tuple(b)], fill="#bab8ad", width=2)
    for index in np.argsort(ground[:, 1])[::-1]:
        x, y, _ = ground[index]
        angle = angles[index]
        def point(side, height):
            return tuple(camera.project((x + side*cos(angle), y + side*sin(angle), height)))
        shirt = tuple(int(v) for v in colours[index])
        trousers = tuple(max(12, int(v * .73)) for v in shirt)
        draw.line([point(-.11, 0), point(-.10, .8)], fill=trousers, width=2)
        draw.line([point(.11, 0), point(.10, .8)], fill=trousers, width=2)
        draw.polygon([point(-.22, 1.4), point(.22, 1.4), point(.16, .78), point(-.16, .78)], fill=shirt)
        draw.line([point(-.26, 1.33), point(-.31, .87)], fill=shirt, width=2)
        draw.line([point(.26, 1.33), point(.31, .87)], fill=shirt, width=2)
        head = point(0, 1.62)
        scale = camera.distance * camera.pixels_per_metre / (camera.distance + y*cos(radians(camera.elevation)) - 1.62*sin(radians(camera.elevation)))
        head_box = (head[0]-.14*scale, head[1]-.17*scale, head[0]+.14*scale, head[1]+.13*scale)
        draw.ellipse(head_box, fill=skin[index % len(skin)])
        draw.arc(head_box, 185, 350, fill="#463d35", width=1)
    return canvas


def prepare(source_path, ratio, output, seed=2005):
    output.mkdir(parents=True, exist_ok=True)
    size = (1696, 2528) if ratio == "2:3" else (2528, 1696)
    camera = Camera(*size)
    with Image.open(source_path) as source:
        canvas, alpha, faces = target(source, size)
    points, colours = formation(canvas, alpha, faces, seed)
    compensated = camera.unproject(points)
    feet = compensated.copy()
    feet[:, 2] = 0
    np.savez_compressed(output / "layout.npz", feet=feet, target_pixels=points, clothing_colours=colours)
    naive = np.column_stack(((points[:, 0]-camera.width/2)/camera.pixels_per_metre,
                             -(points[:, 1]-camera.height/2)/camera.pixels_per_metre, np.full(len(points), .95)))
    corrected_pixels = camera.project(compensated)
    naive_pixels = camera.project(naive)
    depth = camera.distance + compensated[:, 1]*cos(radians(camera.elevation)) - 1.62*sin(radians(camera.elevation))
    scale_ratio = float(depth.max()/depth.min())
    if scale_ratio > 1.08:
        raise ValueError("Near/far scale variation exceeds the study's 8% limit.")
    for name, ground in (("naive", naive), ("compensated", compensated)):
        draw_people(camera, ground, colours, seed).save(output / f"{name}.jpg", quality=95, subsampling=0)
    # Ground plan is a diagnostic: it is NOT the image sent as the camera-view guide.
    plan = Image.new("RGB", size, "#dedbd0")
    plan_draw = ImageDraw.Draw(plan)
    for (x, y, _), colour in zip(compensated, colours):
        u, v = size[0]/2 + x*camera.pixels_per_metre, size[1]/2 - y*camera.pixels_per_metre
        plan_draw.ellipse((u-2, v-2, u+2, v+2), fill=tuple(int(c) for c in colour))
    plan.save(output / "ground-plan.jpg", quality=95)
    target_view = Image.new("RGB", size, "#dedbd0")
    target_view.paste(canvas, (0, 0), Image.fromarray((alpha*255).astype("uint8")))
    target_view.save(output / "target.jpg", quality=95)
    width = 450
    height = round(width*size[1]/size[0])
    board = Image.new("RGB", (width*3, height+78), "white")
    board_draw = ImageDraw.Draw(board)
    font = ImageFont.truetype("C:/Windows/Fonts/arial.ttf", 20)
    labels = (("target.jpg", "Source geometry target"), ("naive.jpg", "Uncompensated ground layout"),
              ("compensated.jpg", "Compensated ground layout"))
    for column, (filename, label) in enumerate(labels):
        with Image.open(output / filename) as image:
            board.paste(image.resize((width, height), Image.Resampling.LANCZOS), (column*width, 48))
        board_draw.text((column*width+12, 12), label, font=font, fill="black")
    board_draw.text((12, height+53), "OFFLINE GEOMETRY STUDY - geometric people, not AI photo outputs", font=font, fill="black")
    board.save(output / "comparison.jpg", quality=95)
    (output / "prompt-only.txt").write_text(CROWD_IDENTITY + SCENE + REFERENCE_ROLES, encoding="utf-8")
    (output / "layout-assisted.txt").write_text(CROWD_IDENTITY + SCENE + REFERENCE_ROLES + LAYOUT_ROLE, encoding="utf-8")
    metrics = {"version": VERSION, "source": str(source_path), "source_sha256": sha256(source_path.read_bytes()).hexdigest(),
               "ratio": ratio, "seed": seed, "camera": camera.__dict__, "people": len(points), "detected_faces": len(faces),
               "compensated_rms_px": float(np.sqrt(np.mean(np.sum((corrected_pixels-points)**2, axis=1)))),
               "naive_rms_px": float(np.sqrt(np.mean(np.sum((naive_pixels-points)**2, axis=1)))),
               "near_far_scale_ratio": scale_ratio, "all_feet_z": 0,
               "guide_sha256": sha256((output / "compensated.jpg").read_bytes()).hexdigest(),
               "note": "Geometry only. No claim of generated likeness, human realism, or provider adherence."}
    (output / "metrics.json").write_text(json.dumps(metrics, indent=2), encoding="utf-8")
    return metrics


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("case", choices=("solo", "couple", "group"))
    parser.add_argument("ratio", choices=("2:3", "3:2"))
    parser.add_argument("--output", type=Path, default=ROOT / ".tools/crowd-perspective-study")
    parser.add_argument("--seed", type=int, default=2005)
    arguments = parser.parse_args()
    sources = {"solo": ROOT / "frontend/e2e/fixtures/fictional-customer.jpg",
               "couple": ROOT / "docs/testing/assets/crowd-portrait/couple.jpg",
               "group": ROOT / "docs/testing/assets/crowd-portrait/group.jpg"}
    print(json.dumps(prepare(sources[arguments.case], arguments.ratio,
                             arguments.output / f"{arguments.case}-{arguments.ratio.replace(':', '-')}", arguments.seed), indent=2))
