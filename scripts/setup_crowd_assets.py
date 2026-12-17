"""Install the checksum-pinned Apache-2.0 human segmentation model locally."""
from hashlib import file_digest
from pathlib import Path
import httpx

ROOT=Path(__file__).resolve().parents[1]
MODEL_SHA256='01eb6a29a5c4d8edb30b56adad9bb3a2a0535338e480724a213e0acfd2d1c73c'
URL='https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2net_human_seg.onnx'


def install():
    target=ROOT/'data/models/u2net_human_seg.onnx'
    if not target.resolve().is_relative_to(ROOT.resolve()):
        raise ValueError('Model destination must remain within this checkout.')
    target.parent.mkdir(parents=True,exist_ok=True)
    if not target.exists():
        temporary=target.with_suffix('.partial')
        try:
            with httpx.stream('GET',URL,follow_redirects=True,timeout=120) as response:
                response.raise_for_status()
                with temporary.open('wb') as stream:
                    for chunk in response.iter_bytes():stream.write(chunk)
            with temporary.open('rb') as stream:
                if file_digest(stream,'sha256').hexdigest()!=MODEL_SHA256:
                    raise ValueError('Downloaded model checksum mismatch.')
            temporary.replace(target)
        finally:
            temporary.unlink(missing_ok=True)
    with target.open('rb') as stream:
        if file_digest(stream,'sha256').hexdigest()!=MODEL_SHA256:
            raise ValueError('Existing model checksum mismatch; it was not overwritten.')
    print('Human model verified. Enable PHOTOBOOTH_CROWD_LOCAL_RENDERER=1 after visual validation.')


if __name__=='__main__':install()
