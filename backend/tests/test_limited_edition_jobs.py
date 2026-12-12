from io import BytesIO
from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app import ai_worker
from app.ai_photos import AIJob, AITemplate
from app.ai_providers import GeneratedImage, IDENTITY_INSTRUCTIONS, MockProvider
from app.limited_edition import IDENTITY, framing_prompt, packaging_prompt
from app.media import asset_path
from test_ai_jobs import booth, body, drain, seed, URL
from test_foundation import BASE, HEADERS, settings

pytestmark = pytest.mark.postgres


@pytest.mark.parametrize("locale", ["en", "tr"])
@pytest.mark.parametrize("ratio", ["2:3", "3:2"])
def test_localized_collectible_jobs_preserve_prompt_master_and_print(booth, monkeypatch, locale, ratio):
    app = booth
    size = (1696, 2528) if ratio == "2:3" else (2528, 1696)
    class FigureProvider(MockProvider):
        async def generate(self, photo, prompt, aspect_ratio, model, image_size, timeout, *, complete_prompt=False, reference_images=()):
            assert complete_prompt and prompt.startswith(IDENTITY)
            assert not reference_images and IDENTITY_INSTRUCTIONS not in prompt
            assert packaging_prompt(locale) in prompt
            assert framing_prompt(ratio) in prompt
            assert "80 percent" not in prompt
            assert "comfortably within the image boundaries and print margins" not in prompt
            assert aspect_ratio == ratio and image_size == "2K"
            output = BytesIO()
            Image.new("RGB", size, "#e1cbaa").save(output, "PNG")
            return GeneratedImage(output.getvalue())
    monkeypatch.setattr(ai_worker, "make_provider", lambda _: FigureProvider(0))
    with TestClient(app, base_url=BASE) as client:
        with app.state.db.begin() as db:
            db.get(AITemplate, "limited-edition").enabled = True
        photo, original = seed(app, client)
        catalog = client.get(URL, params={"asset_id": str(photo)}).json()
        theme = next(item for item in catalog["themes"] if item["id"] == "limited-edition")
        assert theme["names"] == {"en": "Limited Edition", "tr": "Sınırlı Üretim"}
        assert client.get(theme["thumbnail"]).status_code == 200
        request = body(photo, theme_id="limited-edition", locale=locale, output_format=ratio)
        response = client.post(URL, headers=HEADERS, json=request)
        assert response.status_code == 202
        job_id = UUID(response.json()["id"])
        assert client.post(URL, headers=HEADERS, json=request).json()["id"] == str(job_id)
        assert client.post(URL, headers=HEADERS, json={**request, "locale": "tr" if locale == "en" else "en"}).status_code == 409
        assert drain(app) == job_id
        master = client.get(f"{URL}/{job_id}/download").content
        assert client.get(f"{URL}/{job_id}/preview").content == master
        with Image.open(BytesIO(master)) as image:
            assert image.size == size
        with Image.open(asset_path(app.state.settings.data_root, "ai-print", job_id)) as image:
            assert image.size == ((1200, 1800) if ratio == "2:3" else (1800, 1200))
            assert image.info["dpi"] == (300, 300)
        assert asset_path(app.state.settings.data_root, "originals", photo).read_bytes() == original
        with app.state.db() as db:
            job = db.get(AIJob, job_id)
            assert job.locale == locale and job.reference_sha256 is None
            assert packaging_prompt(locale) in job.prompt
