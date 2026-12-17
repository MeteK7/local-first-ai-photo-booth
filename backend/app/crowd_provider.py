"""Local Crowd Portrait execution through the existing saved-photo job queue."""
import asyncio
from io import BytesIO
from PIL import Image
from app.ai_providers import AIFailure,GeneratedImage

VERSION='crowd-photo-v1'
INSTRUCTIONS=(
    'Local photographic crowd renderer '+VERSION+'. Camera elevation 55 degrees, distant weak perspective; '
    'all feet on flat ground. Preserve the source geometry by inverse projection. '
    'Use fictional photographic human assets, density 4x6 screen pixels, independently fitted clothing colours, '
    'protected heads and hands, no photographic face underlay. Native output 3392x5056 or 5056x3392. '
    'The catalog scene below is retained as context; local geometry and fitting use this versioned preset.\n\n'
)


class LocalCrowdProvider:
    name='local-crowd'
    sends_photo=False
    calls_live=False

    async def generate(self,photo,prompt,aspect_ratio,model,image_size,timeout,**kwargs):
        if model!=VERSION:
            raise AIFailure('request')
        def work():
            from app.crowd_renderer import render_image
            with Image.open(BytesIO(photo)) as image:
                if image.width*image.height>50_000_000:
                    raise ValueError('Source exceeds the supported image dimensions.')
                result,_=render_image(image,aspect_ratio)
            stream=BytesIO()
            result.save(stream,'JPEG',quality=96,subsampling=0,dpi=(300,300))
            return GeneratedImage(stream.getvalue())
        try:
            return await asyncio.to_thread(work)
        except (ValueError,OSError) as exc:
            raise AIFailure('failed') from exc
