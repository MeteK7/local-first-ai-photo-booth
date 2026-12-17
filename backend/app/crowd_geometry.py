"""Camera projection and irregular crowd placement, with local subject matting."""
from dataclasses import dataclass
from functools import lru_cache
from math import cos,isfinite,radians,sin
from pathlib import Path
from threading import Lock
from hashlib import file_digest
import cv2
import numpy as np
from PIL import Image,ImageOps
from app.composition import analyze

_matte_lock=Lock()


@lru_cache(maxsize=1)
def _matte_net():
    path=Path(__file__).resolve().parents[2]/'data/models/u2net_human_seg.onnx'
    with path.open('rb') as stream:
        if file_digest(stream,'sha256').hexdigest()!='01eb6a29a5c4d8edb30b56adad9bb3a2a0535338e480724a213e0acfd2d1c73c':
            raise ValueError('Human foreground model checksum mismatch.')
    return cv2.dnn.readNetFromONNX(str(path))


def target(source,size):
    original=ImageOps.exif_transpose(source).convert('RGB')
    subjects=analyze(original)
    if not subjects.faces:
        raise ValueError('No usable source face found for crowd reconstruction.')
    rgb=np.asarray(original.resize((320,320),Image.Resampling.LANCZOS),dtype='float32')/255
    blob=((rgb-np.array([.485,.456,.406]))/np.array([.229,.224,.225])).transpose(2,0,1)[None].astype('float32')
    with _matte_lock:
        net=_matte_net();net.setInput(blob);prediction=net.forward()[0,0]
    prediction=(prediction-prediction.min())/max(float(prediction.max()-prediction.min()),1e-6)
    # Refine network boundaries against actual image colours. This removes
    # rectangular backdrop remnants around hair and cropped clothing edges.
    sample=original.copy();sample.thumbnail((768,768))
    probability=cv2.resize(prediction,sample.size,interpolation=cv2.INTER_LINEAR)
    labels=np.where(probability>.5,cv2.GC_PR_FGD,cv2.GC_PR_BGD).astype('uint8')
    labels[probability>.98]=cv2.GC_FGD
    labels[probability<.02]=cv2.GC_BGD
    if np.any(labels==cv2.GC_BGD) and np.any(labels==cv2.GC_FGD):
        # OpenCV uses process-wide RNG state; use the same lock as inference.
        with _matte_lock:
            cv2.setRNGSeed(1616)
            cv2.grabCut(np.asarray(sample),labels,None,np.zeros((1,65)),np.zeros((1,65)),3,cv2.GC_INIT_WITH_MASK)
        prediction=np.isin(labels,(cv2.GC_FGD,cv2.GC_PR_FGD)).astype('float32')
    factor=min(size[0]*.82/original.width,size[1]*.84/original.height)
    image=original.resize((round(original.width*factor),round(original.height*factor)),Image.Resampling.LANCZOS)
    mask=cv2.resize(prediction,image.size,interpolation=cv2.INTER_LINEAR)
    # The source face is authoritative even when a saliency model misses a
    # dark face or glasses. Preserve that region without inventing face detail.
    for x,y,w,h in subjects.faces:
        left,top=max(0,int(x*image.width)),max(0,int(y*image.height))
        right,bottom=min(image.width,int((x+w)*image.width)),min(image.height,int((y+h)*image.height))
        region=np.zeros(mask.shape,dtype='float32')
        cv2.ellipse(region,((left+right)//2,top+round((bottom-top)*.6)),
                    (max(1,round((right-left)*.42)),max(1,round((bottom-top)*.34))),0,0,360,.98,-1)
        mask=np.maximum(mask,region)
    mask=np.clip((mask-.12)/.76,0,1)
    origin=((size[0]-image.width)//2,(size[1]-image.height)//2)
    canvas=Image.new('RGB',size,'#dedbd0');canvas.paste(image,origin)
    alpha=np.zeros(size[::-1],dtype='float32')
    alpha[origin[1]:origin[1]+image.height,origin[0]:origin[0]+image.width]=mask
    faces=[(origin[0]+x*image.width,origin[1]+y*image.height,w*image.width,h*image.height)
           for x,y,w,h in subjects.faces]
    return canvas,alpha,faces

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
