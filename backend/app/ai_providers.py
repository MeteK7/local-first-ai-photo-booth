"""Image editing providers. No credentials, customer images or provider text are logged."""

import asyncio
import base64
import binascii
import json
import hashlib
import re
from dataclasses import dataclass
from io import BytesIO
from pathlib import Path
from typing import Protocol
from urllib.parse import quote

import httpx
from PIL import Image, ImageDraw, ImageOps

from app.config import Settings

ENDPOINT = "https://generativelanguage.googleapis.com/v1/models/{model}:generateContent"
MAX_IMAGE_BYTES = 20 * 1024 * 1024
PRINT_SIZES = {"3:2": (1800, 1200), "2:3": (1200, 1800)}
IDENTITY_INSTRUCTIONS = (
    "Edit the supplied photograph according to the requested theme. Keep the person's face, identity, skin tone, "
    "age and expression recognisable. Preserve facial features and natural skin texture. "
    "Never imitate any other real or famous person's likeness. Use an original fictional design, "
    "without celebrity references, logos or copyrighted characters. Keep the face unobstructed "
    "and comfortably inside the print margins. Produce one photorealistic image. "
)


class AIFailure(Exception):
    def __init__(self, code: str = "failed", retryable: bool = False, *,
                 diagnostic: str | None = None, http_status: int | None = None):
        super().__init__(code)
        self.code, self.retryable = code, retryable
        # Only fixed categories may reach logs or job metadata. Never provider prose.
        self.diagnostic = diagnostic if diagnostic in {
            "credentials", "billing", "region", "model", "input_image", "request_config",
            "invalid_request", "content_policy", "response_json", "response_shape",
            "image_mime", "image_data", "usage_format", "provider_error",
        } else None
        self.http_status = http_status if isinstance(http_status, int) and 100 <= http_status <= 599 else None


def rejected_request(status: int, payload: bytes) -> AIFailure:
    """Classify Google's errors without retaining messages, headers, prompts or image data."""
    detail = payload.decode("utf-8", errors="replace").lower()
    if any(value in detail for value in ("api key", "api_key", "unauthenticated", "invalid authentication")):
        code, diagnostic = "credentials", "credentials"
    elif any(value in detail for value in ("billing", "paid tier", "paid service", "free tier", "free quota")):
        code, diagnostic = "billing", "billing"
    elif any(value in detail for value in ("safety", "content policy", "content_policy", "blocked")):
        code, diagnostic = "refused", "content_policy"
    elif any(value in detail for value in ("country", "region", "location is not supported")):
        code, diagnostic = "request", "region"
    elif any(value in detail for value in ("input image", "decode image", "image format", "image data", "corrupt base64")):
        code, diagnostic = "request", "input_image"
    elif "model" in detail and status in (400, 404):
        code, diagnostic = "request", "model"
    elif any(value in detail for value in ("response_format", "image_size", "imagesize", "imageconfig", "mime_type", "mimetype", "aspect_ratio", "aspectratio", "delivery", "revision", "unknown name", "unknown field")):
        code, diagnostic = "request", "request_config"
    elif status == 400:
        code, diagnostic = "request", "invalid_request"
    elif status in (401, 403):
        code, diagnostic = "credentials", "credentials"
    else:
        code, diagnostic = "unavailable", "provider_error"
    return AIFailure(code, diagnostic=diagnostic, http_status=status)


@dataclass(frozen=True)
class GeneratedImage:
    image: bytes
    input_tokens: int = 0
    output_tokens: int = 0


class ImageProvider(Protocol):
    name: str
    sends_photo: bool

    async def generate(self, photo: bytes, prompt: str, aspect_ratio: str,
                       model: str, image_size: str, timeout: float, *, complete_prompt: bool = False,
                       reference_images: tuple[bytes, ...] = ()) -> GeneratedImage: ...


def selected_provider(settings: Settings) -> str:
    if not settings.gemini_api_key.get_secret_value() or settings.ai_provider == "mock":
        return "mock"
    return "gemini"


def print_ratio(width: int, height: int, output_format: str = "auto") -> str:
    if output_format in PRINT_SIZES:
        return output_format
    if output_format != "auto":
        raise ValueError("Unsupported print format")
    return "3:2" if width >= height else "2:3"


def oriented_dimensions(path: Path) -> tuple[int, int]:
    with Image.open(path) as image:
        width, height = image.size
        if image.getexif().get(274) in (5, 6, 7, 8):
            width, height = height, width
        return width, height


def upload_copy(source: bytes, max_edge: int = 2048) -> bytes:
    if len(source) > 32 * 1024 * 1024:
        raise AIFailure()
    with Image.open(BytesIO(source)) as original:
        if original.width * original.height > 50_000_000:
            raise AIFailure()
        image = ImageOps.exif_transpose(original).convert("RGB")
        image.thumbnail((max_edge, max_edge), Image.Resampling.LANCZOS)
        # A fresh image strips EXIF, GPS, comments, ICC and camera identifiers.
        clean = Image.new("RGB", image.size)
        clean.paste(image)
        stream = BytesIO()
        clean.save(stream, "JPEG", quality=90, optimize=True)
        return stream.getvalue()


def print_image(source: bytes, aspect_ratio: str) -> bytes:
    if len(source) > MAX_IMAGE_BYTES:
        raise AIFailure()
    with Image.open(BytesIO(source)) as image:
        if image.width * image.height > 30_000_000:
            raise AIFailure()
        oriented = ImageOps.exif_transpose(image).convert("RGB")
        # Small ratio discrepancies in model output are cropped, never stretched.
        size = PRINT_SIZES[aspect_ratio]
        if oriented.width < size[0] or oriented.height < size[1]:
            raise AIFailure("resolution")
        fitted = ImageOps.fit(oriented, size, method=Image.Resampling.LANCZOS)
        clean = Image.new("RGB", size)
        clean.paste(fitted)
        stream = BytesIO()
        clean.save(stream, "JPEG", quality=95, dpi=(300, 300))
        return stream.getvalue()


def load_reference(sha256: str) -> bytes:
    """Resolve an immutable bundled input; never substitute a changed reference."""
    if not re.fullmatch(r"[0-9a-f]{64}", sha256):
        raise AIFailure("request", diagnostic="input_image")
    try:
        content = (Path(__file__).parent / "assets/ai-references" / (sha256 + ".jpg")).read_bytes()
    except OSError:
        raise AIFailure("request", diagnostic="input_image") from None
    if hashlib.sha256(content).hexdigest() != sha256:
        raise AIFailure("request", diagnostic="input_image")
    return content


def native_image(source: bytes, aspect_ratio: str) -> bytes:
    """Normalize a digital master without discarding any native image pixels."""
    if len(source) > MAX_IMAGE_BYTES:
        raise AIFailure()
    with Image.open(BytesIO(source)) as image:
        if image.width * image.height > 30_000_000:
            raise AIFailure()
        oriented = ImageOps.exif_transpose(image).convert("RGB")
        minimum = PRINT_SIZES[aspect_ratio]
        if oriented.width < minimum[0] or oriented.height < minimum[1]:
            raise AIFailure("resolution")
        clean = Image.new("RGB", oriented.size)
        clean.paste(oriented)
        output = BytesIO()
        clean.save(output, "JPEG", quality=95, subsampling=0, dpi=(300, 300))
        if output.tell() > MAX_IMAGE_BYTES:
            raise AIFailure("resolution")
        return output.getvalue()


class MockProvider:
    name, sends_photo = "mock", False

    def __init__(self, delay: float = .8, outcome: str = "success"):
        self.delay, self.outcome = delay, outcome

    async def generate(self, photo, prompt, aspect_ratio, model, image_size, timeout, *, complete_prompt=False, reference_images=()):
        if self.outcome == "timeout":
            await asyncio.sleep(timeout + 1)
        await asyncio.sleep(min(self.delay, timeout))
        if self.outcome in ("failure", "refusal"):
            raise AIFailure("refused" if self.outcome == "refusal" else "failed")
        # Bundled offline sample, intentionally never a customer's generated likeness.
        sample = Path(__file__).parent / "assets" / "motion-study-sample.jpg"
        with Image.open(sample) as image:
            canvas = ImageOps.fit(image.convert("RGB"), PRINT_SIZES[aspect_ratio],
                                  method=Image.Resampling.LANCZOS)
            draw = ImageDraw.Draw(canvas)
            draw.rectangle((0, canvas.height - 80, canvas.width, canvas.height), fill="#13171d")
            draw.text((30, canvas.height - 60), "MOCK / SAMPLE - NOT AI GENERATED", fill="white", font_size=30)
            output = BytesIO()
            canvas.save(output, "JPEG", quality=95)
            return GeneratedImage(output.getvalue())


class GeminiProvider:
    name, sends_photo = "gemini", True

    def __init__(self, key: str, transport: httpx.AsyncBaseTransport | None = None):
        self._key, self._transport = key, transport

    async def generate(self, photo, prompt, aspect_ratio, model, image_size, timeout, *, complete_prompt=False, reference_images=()):
        # generateContent is stateless: no stored interaction, history or file upload.
        body = {
            "contents": [{"role": "user", "parts": [
                {"text": prompt if complete_prompt or prompt.startswith(IDENTITY_INSTRUCTIONS) else IDENTITY_INSTRUCTIONS + prompt},
                {"inlineData": {"mimeType": "image/jpeg", "data": base64.b64encode(photo).decode("ascii")}},
                *[{"inlineData": {"mimeType": "image/jpeg", "data": base64.b64encode(reference).decode("ascii")}}
                  for reference in reference_images],
            ]}],
            "generationConfig": {"responseModalities": ["IMAGE"],
                                 "imageConfig": {"aspectRatio": aspect_ratio, "imageSize": image_size}},
        }
        headers = {"x-goog-api-key": self._key}
        endpoint = ENDPOINT.format(model=quote(model.removeprefix("models/"), safe=""))
        try:
            async with httpx.AsyncClient(transport=self._transport, follow_redirects=False,
                                        timeout=httpx.Timeout(timeout, connect=min(5, timeout))) as client:
                async with client.stream("POST", endpoint, headers=headers, json=body) as response:
                    # Only explicit rejections are retried. An uncertain read timeout could already be billed.
                    if response.status_code in (429, 503):
                        raise AIFailure("unavailable", retryable=True, http_status=response.status_code,
                                        diagnostic="provider_error")
                    if response.status_code != 200:
                        # Bound error bodies as well as success bodies.
                        error = bytearray()
                        async for chunk in response.aiter_bytes():
                            error.extend(chunk[:max(0, 65536 - len(error))])
                            if len(error) >= 65536:
                                break
                        raise rejected_request(response.status_code, bytes(error))
                    chunks, length = [], 0
                    async for chunk in response.aiter_bytes():
                        length += len(chunk)
                        if length > MAX_IMAGE_BYTES * 2:
                            raise AIFailure()
                        chunks.append(chunk)
                    result = json.loads(b"".join(chunks))
        except (httpx.ConnectError, httpx.ConnectTimeout):
            raise AIFailure("offline", retryable=True) from None
        except httpx.TimeoutException:
            raise AIFailure("timeout") from None
        except httpx.HTTPError:
            raise AIFailure("unavailable") from None
        except (ValueError, TypeError):
            raise AIFailure("response", diagnostic="response_json") from None
        try:
            blocked = {"SAFETY", "IMAGE_SAFETY", "PROHIBITED_CONTENT", "IMAGE_PROHIBITED_CONTENT", "BLOCKLIST", "RECITATION"}
            if (result.get("promptFeedback") or {}).get("blockReason") in blocked:
                raise AIFailure("refused", diagnostic="content_policy")
            candidates = result.get("candidates") or []
            if any(candidate.get("finishReason") in blocked for candidate in candidates):
                raise AIFailure("refused", diagnostic="content_policy")
            parts = [part for candidate in candidates if candidate.get("finishReason") in (None, "STOP")
                     for part in (candidate.get("content") or {}).get("parts", []) if not part.get("thought")]
            # Thought images are internal previews; only a final inline image is deliverable.
            image = next((part.get("inlineData") for part in parts if (part.get("inlineData") or {}).get("data")), None)
            if image is None:
                if any(part.get("text") for part in parts):
                    raise AIFailure("refused", diagnostic="content_policy")
                raise AIFailure("response", diagnostic="response_shape")
            if image.get("mimeType") not in (None, "image/jpeg", "image/png", "image/webp"):
                raise AIFailure("response", diagnostic="image_mime")
            raw = base64.b64decode(image["data"], validate=True)
            if not raw or len(raw) > MAX_IMAGE_BYTES:
                raise AIFailure("response", diagnostic="image_data")
            usage = result.get("usageMetadata") or {}
            return GeneratedImage(raw, int(usage.get("promptTokenCount") or 0),
                                  int(usage.get("candidatesTokenCount") or 0) + int(usage.get("thoughtsTokenCount") or 0))
        except (ValueError, TypeError, KeyError, AttributeError, binascii.Error):
            raise AIFailure("response", diagnostic="response_shape") from None


def make_provider(settings: Settings) -> ImageProvider:
    if selected_provider(settings) == "mock":
        return MockProvider(settings.ai_mock_delay_seconds)
    return GeminiProvider(settings.gemini_api_key.get_secret_value())


async def available(settings: Settings) -> tuple[bool, str]:
    if selected_provider(settings) == "mock":
        return (True, "mock") if settings.ai_mock_preview else (False, "noKey")
    # Connectivity probe contains no key, prompt, photo or session identifiers.
    try:
        async with httpx.AsyncClient(timeout=2, follow_redirects=False) as client:
            response = await client.head("https://generativelanguage.googleapis.com/")
        return (True, "ready") if response.status_code < 500 else (False, "offline")
    except httpx.HTTPError:
        return False, "offline"
