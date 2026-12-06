import asyncio
import base64
import json
from datetime import UTC, datetime
from io import BytesIO

import httpx
import pytest
from PIL import Image
from pydantic import SecretStr

from app.ai_providers import (AIFailure, GeminiProvider, IDENTITY_INSTRUCTIONS, MockProvider, available, make_provider,
                              print_image, print_ratio, selected_provider, upload_copy)
from app.config import Settings
from app.ai_photos import usage_day
from app.time_machine import year_prompt


def jpeg(size=(2528, 1696)):
    output = BytesIO()
    with Image.new("RGB", size, "#846142") as image:
        exif = Image.Exif()
        exif[270] = "PRIVATE CAMERA COMMENT"
        image.save(output, "JPEG", exif=exif)
    return output.getvalue()


def test_missing_key_defaults_to_mock_but_customer_option_is_disabled():
    settings = Settings(_env_file=None, ai_provider="gemini", gemini_api_key=SecretStr(""))
    assert isinstance(make_provider(settings), MockProvider)
    assert asyncio.run(available(settings)) == (False, "noKey")
    assert asyncio.run(available(settings.model_copy(update={"ai_mock_preview": True}))) == (True, "mock")


def test_key_is_secret_and_model_configurable():
    settings = Settings(_env_file=None, ai_provider="auto", gemini_api_key=SecretStr("fake-test-key"), ai_model="configurable")
    assert selected_provider(settings) == "gemini"
    assert settings.ai_model == "configurable"
    assert "fake-test-key" not in repr(settings)


@pytest.mark.parametrize(("size", "format", "ratio"), [
    ((6000, 4000), "auto", "3:2"), ((4000, 6000), "auto", "2:3"),
    ((6000, 4000), "2:3", "2:3"), ((4000, 6000), "3:2", "3:2"),
])
def test_photo_orientation_and_selected_print_format(size, format, ratio):
    assert print_ratio(*size, format) == ratio


def test_upload_copy_downscales_strips_metadata_and_preserves_source():
    original = jpeg((6000, 4000))
    working = upload_copy(original)
    with Image.open(BytesIO(working)) as image:
        assert image.size == (2048, 1365)
        assert not image.getexif()
        assert "icc_profile" not in image.info
    with Image.open(BytesIO(original)) as image:
        assert image.size == (6000, 4000)
        assert image.getexif()[270] == "PRIVATE CAMERA COMMENT"


@pytest.mark.parametrize(("ratio", "size"), [("3:2", (1800, 1200)), ("2:3", (1200, 1800))])
def test_final_print_size_and_dpi_without_stretching(ratio, size):
    # A square with a circular subject must keep the circle circular after center crop.
    from PIL import ImageDraw
    source = Image.new("RGB", (2600, 2600), "white")
    ImageDraw.Draw(source).ellipse((1000, 1000, 1600, 1600), fill="black")
    stream = BytesIO()
    source.save(stream, "PNG")
    with Image.open(BytesIO(print_image(stream.getvalue(), ratio))) as image:
        assert image.size == size
        assert image.info["dpi"] == (300, 300)
        assert not image.getexif()
        mask = image.convert("L").point(lambda pixel: 255 if pixel < 80 else 0)
        left, top, right, bottom = mask.getbbox()
        assert abs((right - left) - (bottom - top)) <= 2


def test_too_small_result_is_not_silently_upscaled():
    with pytest.raises(AIFailure, match="resolution"):
        print_image(jpeg((1264, 848)), "3:2")


def test_mock_returns_printable_sample_without_network():
    result = asyncio.run(MockProvider(0).generate(b"selected photo", "prompt", "2:3", "mock", "2K", 5))
    with Image.open(BytesIO(result.image)) as image:
        assert image.size == (1200, 1800)


@pytest.mark.parametrize('prompt', ['theme', IDENTITY_INSTRUCTIONS + 'Time Machine. ' + year_prompt(1985)])
def test_gemini_rest_contract_with_fake_transport_only(prompt):
    image = jpeg()
    def respond(request):
        body = json.loads(request.content)
        assert request.url.path == "/v1/models/configured-model:generateContent"
        assert "key" not in request.url.query.decode()
        assert request.headers["x-goog-api-key"] == "fake"
        assert "Api-Revision" not in request.headers
        assert set(body) == {"contents", "generationConfig"}
        assert body["generationConfig"] == {"responseModalities": ["IMAGE"],
                                              "imageConfig": {"aspectRatio": "3:2", "imageSize": "2K"}}
        assert len(body["contents"]) == 1
        parts = body["contents"][0]["parts"]
        assert len(parts) == 2
        assert base64.b64decode(parts[1]["inlineData"]["data"]) == b"only-selected-photo"
        assert "identity" in parts[0]["text"]
        assert "Edit only the person" not in parts[0]["text"]
        assert parts[0]["text"].count(IDENTITY_INSTRUCTIONS) == 1
        if '1985' in prompt:
            assert parts[0]['text'] == prompt
            assert 'Transform the entire scene, including the foreground and background.' in parts[0]['text']
            assert 'Rebuild the environment for 1985' in parts[0]['text']
        return httpx.Response(200, json={"candidates": [{"finishReason": "STOP", "content": {"parts": [
            {"inlineData": {"mimeType": "image/jpeg", "data": base64.b64encode(image).decode()}}]}}],
            "usageMetadata": {"promptTokenCount": 42, "candidatesTokenCount": 1680}})
    provider = GeminiProvider("fake", httpx.MockTransport(respond))
    result = asyncio.run(provider.generate(b"only-selected-photo", prompt, "3:2", "configured-model", "2K", 5))
    assert result.image == image
    assert (result.input_tokens, result.output_tokens) == (42, 1680)


@pytest.mark.parametrize(("status", "body", "code", "retryable"), [
    (429, {}, "unavailable", True), (503, {}, "unavailable", True),
    (403, {"error": "do not expose"}, "credentials", False),
    (400, {"error": "SAFETY blocked"}, "refused", False),
    (200, {"candidates": [{"finishReason": "OTHER"}]}, "response", False),
    (200, {"promptFeedback": {"blockReason": "SAFETY"}}, "refused", False),
    (200, {"candidates": [{"finishReason": "STOP", "content": {"parts": [{"text": "no"}]}}]}, "refused", False),
])
def test_provider_failures_are_sanitized(status, body, code, retryable):
    provider = GeminiProvider("fake", httpx.MockTransport(lambda _: httpx.Response(status, json=body)))
    with pytest.raises(AIFailure) as error:
        asyncio.run(provider.generate(b"photo", "theme", "3:2", "model", "2K", 5))
    assert error.value.code == code
    assert error.value.retryable == retryable
    assert "fake" not in str(error.value)


def test_read_timeout_is_not_automatically_retried():
    def respond(request):
        raise httpx.ReadTimeout("sensitive upstream message", request=request)
    provider = GeminiProvider("fake", httpx.MockTransport(respond))
    with pytest.raises(AIFailure) as error:
        asyncio.run(provider.generate(b"photo", "theme", "3:2", "model", "2K", 5))
    assert (error.value.code, error.value.retryable) == ("timeout", False)


def test_offline_probe_disables_ai_without_sending_credentials(monkeypatch):
    class Offline:
        async def __aenter__(self): return self
        async def __aexit__(self, *args): pass
        async def head(self, url): raise httpx.ConnectError("offline")
    monkeypatch.setattr(httpx, "AsyncClient", lambda **kwargs: Offline())
    settings = Settings(_env_file=None, ai_provider="auto", gemini_api_key=SecretStr("fake"))
    assert asyncio.run(available(settings)) == (False, "offline")


def test_daily_cap_uses_configured_local_midnight():
    settings = Settings(_env_file=None, ai_timezone="Europe/Istanbul")
    assert usage_day(settings, datetime(2026, 11, 29, 21, 30, tzinfo=UTC)) == datetime(2026, 11, 29, 21, tzinfo=UTC)


@pytest.mark.parametrize(("message", "code", "diagnostic"), [
    ("API key not valid", "credentials", "credentials"),
    ("Enable billing to use this model", "billing", "billing"),
    ("Free tier is unavailable in your country", "billing", "billing"),
    ("Unable to process input image", "request", "input_image"),
    ("Unknown field response_format.delivery", "request", "request_config"),
    ("The request has an invalid argument", "request", "invalid_request"),
])
def test_http_400_is_actionable_without_retaining_provider_text(message, code, diagnostic):
    provider = GeminiProvider("fake", httpx.MockTransport(lambda _: httpx.Response(400, json={
        "error": {"code": 400, "message": message + " PRIVATE_IMAGE_DATA fake-api-secret"},
    })))
    with pytest.raises(AIFailure) as error:
        asyncio.run(provider.generate(b"photo", "theme", "3:2", "model", "2K", 5))
    failure = error.value
    assert (failure.code, failure.diagnostic, failure.http_status) == (code, diagnostic, 400)
    assert not failure.retryable
    assert "PRIVATE_IMAGE_DATA" not in str(vars(failure))
    assert "fake-api-secret" not in str(vars(failure))


def test_malformed_success_has_a_response_diagnostic():
    provider = GeminiProvider("fake", httpx.MockTransport(lambda _: httpx.Response(200, content=b"not JSON")))
    with pytest.raises(AIFailure) as error:
        asyncio.run(provider.generate(b"photo", "theme", "3:2", "model", "2K", 5))
    assert (error.value.code, error.value.diagnostic) == ("response", "response_json")


def test_diagnostic_fields_cannot_hold_arbitrary_provider_content():
    failure = AIFailure("failed", diagnostic="PRIVATE_IMAGE_OR_KEY", http_status="PRIVATE_IMAGE_OR_KEY")
    assert failure.diagnostic is None
    assert failure.http_status is None


def test_stateless_image_response_uses_final_image_and_accepts_optional_metadata():
    final = jpeg()
    payload = {"candidates": [{"finishReason": "STOP", "content": {"parts": [
        {"thought": True, "inlineData": {"mimeType": "image/png", "data": base64.b64encode(b"internal preview").decode()}},
        {"inlineData": {"data": base64.b64encode(final).decode()}},
    ]}}], "usageMetadata": {"promptTokenCount": None, "candidatesTokenCount": 1680, "thoughtsTokenCount": 12}}
    provider = GeminiProvider("fake", httpx.MockTransport(lambda _: httpx.Response(200, json=payload)))
    result = asyncio.run(provider.generate(b"photo", "theme", "3:2", "models/gemini-nano-banana-2.1", "2K", 5))
    assert result.image == final
    assert (result.input_tokens, result.output_tokens) == (0, 1692)


def test_stateless_png_output_is_converted_to_exact_print_jpeg():
    stream = BytesIO()
    with Image.new("RGB", (1696, 2528), "#816243") as image:
        image.save(stream, "PNG")
    payload = {"candidates": [{"finishReason": "STOP", "content": {"parts": [
        {"inlineData": {"mimeType": "image/png", "data": base64.b64encode(stream.getvalue()).decode()}},
    ]}}]}
    provider = GeminiProvider("fake", httpx.MockTransport(lambda _: httpx.Response(200, json=payload)))
    result = asyncio.run(provider.generate(b"photo", "theme", "2:3", "model", "2K", 5))
    with Image.open(BytesIO(print_image(result.image, "2:3"))) as image:
        assert image.format == "JPEG" and image.size == (1200, 1800) and image.info["dpi"] == (300, 300)
