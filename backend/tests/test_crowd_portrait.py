import asyncio
import base64
from io import BytesIO
import json
from pathlib import Path
import httpx
import pytest
from PIL import Image, JpegImagePlugin
from app import crowd_portrait
from app.ai_providers import AIFailure, GeminiProvider, IDENTITY_INSTRUCTIONS, MockProvider, print_image


def encoded(size):
    with Image.new("RGB",size,"#bd7955") as image, BytesIO() as stream:
        image.save(stream,"JPEG",exif=Image.Exif())
        return stream.getvalue()


@pytest.mark.parametrize("ratio",["3:2","2:3"])
def test_crowd_retains_native_detail_without_upscaling_or_metadata(ratio):
    size=crowd_portrait.DETAIL_SIZES[ratio]
    with Image.open(BytesIO(print_image(encoded(size),ratio,preserve_detail=True))) as result:
        assert result.size==size and result.info["dpi"]==(300,300)
        assert not result.getexif()
        assert JpegImagePlugin.get_sampling(result)==0
    with pytest.raises(AIFailure,match="resolution"):
        print_image(encoded((1800,1800)),ratio,preserve_detail=True)
    # Ordinary themes retain the established print-size processing.
    with Image.open(BytesIO(print_image(encoded(size),ratio))) as normal:
        assert max(normal.size)==1800


def test_prompt_preserves_group_identity_oblique_view_and_visible_humans():
    text=(Path(__file__).parents[1]/"app/prompts/one_in_a_million.txt").read_text(encoding="utf-8")
    for required in ["OBLIQUE", "45–60", "2,000–4,000", "24–40", "anamorphically", "EVERY subject", "two arms and two legs", "NO original photograph", "strict top-down"]:
        assert required in text


def test_crowd_provider_uses_4k_and_does_not_reintroduce_literal_skin():
    prompt=crowd_portrait.IDENTITY_INSTRUCTIONS+"An oblique crowd portrait."
    def respond(request):
        body=json.loads(request.content)
        assert body["contents"][0]["parts"][0]["text"]==prompt
        assert IDENTITY_INSTRUCTIONS not in body["contents"][0]["parts"][0]["text"]
        assert body["generationConfig"]["imageConfig"]=={"aspectRatio":"3:2","imageSize":"4K"}
        return httpx.Response(200,json={"candidates":[{"content":{"parts":[{"inlineData":{"mimeType":"image/jpeg","data":base64.b64encode(encoded((3840,2560))).decode()}}]}}]})
    asyncio.run(GeminiProvider("fake",transport=httpx.MockTransport(respond)).generate(b"only-photo",prompt,"3:2","configured-model","4K",10))


def test_mock_crowd_output_is_high_resolution_but_clearly_a_sample():
    image=asyncio.run(MockProvider(0).generate(b"unused","prompt","2:3","mock","4K",5))
    with Image.open(BytesIO(image.image)) as result: assert result.size==(2560,3840)


def test_larger_native_crowd_result_is_not_downsampled_to_print_pixels():
    with Image.open(BytesIO(print_image(encoded((4500,3000)),"3:2",preserve_detail=True))) as result:
        assert result.size==(4500,3000)
