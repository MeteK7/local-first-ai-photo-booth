import asyncio
import base64
import hashlib
import json
from io import BytesIO
from types import SimpleNamespace

import httpx
import pytest
from PIL import Image, ImageDraw

from app.ai_providers import AIFailure, GeminiProvider, IDENTITY_INSTRUCTIONS, load_reference, native_image, print_image
from app.ai_theme_prompts import CROWD_IDENTITY, CROWD_PROMPT, CROWD_REFERENCE_SHA256, identity_for_theme
from app.developer_providers import ReplayStore
from app.results import print_result_area


def image_bytes(size=(2528, 1696), orientation=1):
    image = Image.new("RGB", size, "#aa7040")
    ImageDraw.Draw(image).rectangle((0, 0, 8, 8), fill="red")
    exif = Image.Exif()
    exif[270], exif[274] = "PRIVATE", orientation
    output = BytesIO()
    image.save(output, "PNG", exif=exif)
    return output.getvalue()


def test_crowd_identity_is_isolated_from_other_themes():
    assert identity_for_theme("crowd-portrait", IDENTITY_INSTRUCTIONS) == CROWD_IDENTITY
    assert "individual clothed people" in CROWD_IDENTITY
    assert "natural skin texture" not in CROWD_IDENTITY
    for theme in ("time-machine", "scientist", "astronaut", "red-carpet", "superhero", "tiny-world", "custom"):
        assert identity_for_theme(theme, IDENTITY_INSTRUCTIONS) == IDENTITY_INSTRUCTIONS


def test_complete_prompt_reaches_gemini_without_standard_skin_instruction():
    prompt = CROWD_PROMPT
    def respond(request):
        parts = json.loads(request.content)["contents"][0]["parts"]
        assert parts[0]["text"] == prompt
        assert IDENTITY_INSTRUCTIONS not in parts[0]["text"]
        assert base64.b64decode(parts[1]["inlineData"]["data"]) == b"selected"
        return httpx.Response(200, json={"candidates": [{"finishReason": "STOP", "content": {"parts": [
            {"inlineData": {"mimeType": "image/png", "data": base64.b64encode(image_bytes()).decode()}}]}}]})
    asyncio.run(GeminiProvider("fake", httpx.MockTransport(respond)).generate(
        b"selected", prompt, "3:2", "configured", "2K", 5, complete_prompt=True))


def test_reference_input_follows_selected_photo_and_participates_in_replay_key():
    reference = load_reference(CROWD_REFERENCE_SHA256)
    def respond(request):
        parts = json.loads(request.content)["contents"][0]["parts"]
        assert len(parts) == 3
        assert base64.b64decode(parts[1]["inlineData"]["data"]) == b"selected"
        assert base64.b64decode(parts[2]["inlineData"]["data"]) == reference
        return httpx.Response(200, json={"candidates": [{"finishReason": "STOP", "content": {"parts": [
            {"inlineData": {"data": base64.b64encode(image_bytes()).decode()}}]}}]})
    asyncio.run(GeminiProvider("fake", httpx.MockTransport(respond)).generate(
        b"selected", CROWD_IDENTITY, "3:2", "configured", "2K", 5,
        complete_prompt=True, reference_images=(reference,)))
    args = (b"selected", "crowd-portrait", "model", "prompt", "1", "3:2", "2K")
    plain, metadata = ReplayStore.identity(*args)
    assert "reference_sha256" not in metadata  # Preserve keys of existing replay entries.
    assert ReplayStore.identity(*args, CROWD_REFERENCE_SHA256)[0] != plain
    assert ReplayStore.identity(*args, "a" * 64)[0] != ReplayStore.identity(*args, CROWD_REFERENCE_SHA256)[0]


def test_reviewed_prompt_and_reference_match_the_approved_inputs():
    assert hashlib.sha256(CROWD_PROMPT.encode()).hexdigest() == "5119f493913e261a7ffc992da9ed50da87e8fb9e101518583bce34d35f612e71"
    assert CROWD_REFERENCE_SHA256 == "9fbf7f85a8c11c85bb1d95a142b0a1d5a53dd2626896364ae79464ba17278f26"
    assert load_reference("bb63af9cb0fe99e6b3c73c8943717eba72125effe1306ebe01b07544cdc227a9")  # Existing job snapshots remain loadable.


@pytest.mark.parametrize("value", ["../outside", "a" * 64, "", "A" * 64])
def test_missing_or_invalid_reference_fails_without_silent_substitution(value):
    with pytest.raises(AIFailure, match="request"):
        load_reference(value)


@pytest.mark.parametrize(("ratio", "orientation", "master_size", "print_size"), [
    ("3:2", 1, (2528, 1696), (1800, 1200)),
    ("2:3", 6, (1696, 2528), (1200, 1800)),
])
def test_native_master_keeps_dimensions_and_print_is_separate(ratio, orientation, master_size, print_size):
    source = image_bytes(orientation=orientation)
    master = native_image(source, ratio)
    with Image.open(BytesIO(master)) as image:
        assert image.size == master_size
        assert not image.getexif()
        assert "icc_profile" not in image.info
        assert image.info["dpi"] == (300, 300)
        if orientation == 1:
            assert image.getpixel((2, 2))[0] > 240  # The native edge wasn't cropped.
    with Image.open(BytesIO(print_image(master, ratio))) as image:
        assert image.size == print_size


def test_native_master_does_not_upscale_undersized_response():
    with pytest.raises(AIFailure, match="resolution"):
        native_image(image_bytes((1000, 700)), "3:2")


def test_only_crowd_printing_uses_derivative():
    db = SimpleNamespace(get=lambda *args: SimpleNamespace(template_id="crowd-portrait"))
    assert print_result_area(db, "effect", None) == "ai-print"
    db.get = lambda *args: SimpleNamespace(template_id="scientist")
    assert print_result_area(db, "effect", None) == "ai-generated"
    assert print_result_area(db, "original", None) == "originals"
