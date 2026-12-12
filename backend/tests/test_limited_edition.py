import asyncio
import base64
import json
from io import BytesIO
from types import SimpleNamespace
from uuid import uuid4

import httpx
import pytest
from PIL import Image
from pydantic import ValidationError

from app.ai_photos import GenerateRequest
from app.ai_providers import GeminiProvider, IDENTITY_INSTRUCTIONS
from app.ai_theme_prompts import CROWD_IDENTITY, identity_for_theme
from app.limited_edition import IDENTITY, framing_prompt, packaging_prompt
from app.results import print_result_area


@pytest.mark.parametrize(("locale", "title", "label"), [
    ("en", "LIMITED EDITION", "1 OF 1"), ("tr", "SINIRLI ÜRETİM", "1/1"),
])
def test_packaging_text_and_manufactured_identity_reach_provider(locale, title, label):
    prompt = identity_for_theme("limited-edition", IDENTITY_INSTRUCTIONS) + packaging_prompt(locale)
    assert prompt.startswith(IDENTITY)
    assert "natural skin texture" not in prompt
    assert f'"{title}"' in prompt and f'"{label}"' in prompt
    output = BytesIO()
    Image.new("RGB", (1696, 2528)).save(output, "PNG")
    def respond(request):
        payload = json.loads(request.content)
        parts = payload["contents"][0]["parts"]
        assert len(parts) == 2  # This theme uses the source alone, never the crowd reference.
        assert parts[0]["text"] == prompt
        if locale == "tr":
            assert '"SINIRLI ÜRETİM"' in parts[0]["text"]
            assert "all three I letters are plain dotless uppercase I (U+0049)" in parts[0]["text"]
            assert "Turkish capital İ (U+0130)" in parts[0]["text"]
        else:
            assert "dotless uppercase I" not in parts[0]["text"]
        assert base64.b64decode(parts[1]["inlineData"]["data"]) == b"source"
        assert IDENTITY_INSTRUCTIONS not in parts[0]["text"]
        return httpx.Response(200, json={"candidates": [{"finishReason": "STOP", "content": {"parts": [
            {"inlineData": {"mimeType": "image/png", "data": base64.b64encode(output.getvalue()).decode()}}]}}]})
    asyncio.run(GeminiProvider("fake", httpx.MockTransport(respond)).generate(
        b"source", prompt, "2:3", "configured", "2K", 5, complete_prompt=True))


def test_other_identity_instructions_and_standard_print_routing_are_unchanged():
    assert identity_for_theme("crowd-portrait", IDENTITY_INSTRUCTIONS) == CROWD_IDENTITY
    assert identity_for_theme("scientist", IDENTITY_INSTRUCTIONS) == IDENTITY_INSTRUCTIONS
    db = SimpleNamespace(get=lambda *args: SimpleNamespace(template_id="limited-edition"))
    assert print_result_area(db, "effect", uuid4()) == "ai-print"


def test_locale_defaults_for_existing_clients_and_rejects_unsupported_values():
    body = {"asset_id": uuid4(), "theme_id": "limited-edition", "request_id": uuid4(), "consent_provider": "mock"}
    assert GenerateRequest(**body).locale == "en"
    assert GenerateRequest(**body, locale="tr").locale == "tr"
    with pytest.raises(ValidationError):
        GenerateRequest(**body, locale="de")


def test_framing_adapts_actual_package_shape_and_keeps_all_edges_visible():
    assert "wide, horizontally proportioned" in framing_prompt("3:2")
    assert "portrait-format" in framing_prompt("2:3")
    for ratio in ("3:2", "2:3"):
        assert "all four outer corners" in framing_prompt(ratio)
        assert "fill the canvas edge-to-edge" in framing_prompt(ratio)
        assert "only in the small corner cutouts" in framing_prompt(ratio)
