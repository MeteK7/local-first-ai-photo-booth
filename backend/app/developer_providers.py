"""Local replay storage and provider substitution for explicitly marked test jobs."""

import hashlib
import json
import os
import re
from pathlib import Path
from tempfile import NamedTemporaryFile
from threading import RLock

from app.ai_providers import AIFailure, GeneratedImage, GeminiProvider, MockProvider


class ReplayStore:
    lock = RLock()

    def __init__(self, settings):
        self.root = (settings.developer_replay_dir or settings.data_root / "developer-replay").resolve()

    @staticmethod
    def identity(photo, theme, model, prompt, version, ratio, size, reference_sha256=None):
        metadata = {"photo_sha256": hashlib.sha256(photo).hexdigest(), "theme": theme, "model": model,
                    "prompt_sha256": hashlib.sha256(prompt.encode()).hexdigest(), "prompt_version": version,
                    "aspect_ratio": ratio, "image_size": size}
        if reference_sha256 is not None:
            metadata["reference_sha256"] = reference_sha256
        key = hashlib.sha256(json.dumps(metadata, sort_keys=True).encode()).hexdigest()
        return key, metadata

    def read(self, key):
        with self.lock:
            try:
                image, manifest = self.root / f"{key}.jpg", self.root / f"{key}.json"
                if image.is_symlink() or manifest.is_symlink():
                    return None
                if json.loads(manifest.read_text(encoding="utf-8"))["key"] != key:
                    return None
                if image.stat().st_size > 20 * 1024 * 1024:
                    return None
                return image.read_bytes()
            except (OSError, ValueError, KeyError):
                return None

    def save(self, key, metadata, image):
        with self.lock:
            self.root.mkdir(parents=True, exist_ok=True)
            for suffix, content in (("jpg", image), ("json", json.dumps({"key": key, **metadata}).encode())):
                temporary = None
                try:
                    with NamedTemporaryFile(dir=self.root, suffix=".partial", delete=False) as stream:
                        temporary = Path(stream.name)
                        stream.write(content); stream.flush(); os.fsync(stream.fileno())
                    temporary.replace(self.root / f"{key}.{suffix}")
                finally:
                    if temporary is not None:
                        temporary.unlink(missing_ok=True)

    def entries(self):
        with self.lock:
            if not self.root.is_dir():
                return []
            entries = []
            for path in self.root.glob("*.json"):
                image = path.with_suffix(".jpg")
                try:
                    if (re.fullmatch(r"[0-9a-f]{64}", path.stem) and not path.is_symlink()
                            and not image.is_symlink() and image.is_file()
                            and json.loads(path.read_text(encoding="utf-8"))["key"] == path.stem):
                        entries.append(path.stem)
                except (OSError, ValueError, KeyError):
                    continue
            return entries

    def clear(self):
        with self.lock:
            count = len(self.entries())
            if self.root.is_dir():
                for path in self.root.iterdir():
                    if (re.fullmatch(r"[0-9a-f]{64}\.(jpg|json)", path.name)
                            and not path.is_symlink() and path.resolve().parent == self.root):
                        path.unlink()
            return count


class ReplayProvider:
    def __init__(self, image, fallback=None):
        self.image, self.fallback = image, fallback
        self.name = "gemini" if fallback is not None else "mock"
        self.sends_photo = fallback is not None
        self.calls_live = image is None and fallback is not None

    async def generate(self, *args, **kwargs):
        if self.image is not None:
            return GeneratedImage(self.image)
        if self.fallback is None:
            raise AIFailure("replayMiss")
        return await self.fallback.generate(*args, **kwargs)


def test_provider(settings, job, photo):
    config = job.test_config or {}
    mode = config.get("mode", "simulate")
    if mode == "simulate":
        provider = MockProvider(config.get("delay", 5), config.get("outcome", "success"))
        provider.calls_live = False
        return provider
    if mode == "replay":
        key, _ = ReplayStore.identity(photo, job.template_id, job.model, job.prompt,
                                     job.prompt_version, job.aspect_ratio, job.image_size, job.reference_sha256)
        image = ReplayStore(settings).read(key)
        fallback = None
        if config.get("allow_live"):
            fallback = GeminiProvider(settings.gemini_api_key.get_secret_value())
            if image is None and not settings.gemini_api_key.get_secret_value():
                raise AIFailure("credentials")
        return ReplayProvider(image, fallback)
    if mode != "live" or not settings.gemini_api_key.get_secret_value():
        raise AIFailure("credentials")
    provider = GeminiProvider(settings.gemini_api_key.get_secret_value())
    provider.calls_live = True
    return provider
