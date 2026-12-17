from io import BytesIO
from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app import ai_worker
from app.ai_photos import AIJob, AITemplate
from app.ai_providers import IDENTITY_INSTRUCTIONS, MockProvider, upload_copy
from app.media import asset_path
from test_ai_jobs import booth, body, drain, seed, URL
from test_foundation import BASE, HEADERS, settings

pytestmark = pytest.mark.postgres


@pytest.mark.parametrize(("locale", "ratio"), [("en", "3:2"), ("tr", "2:3")])
def test_coffee_catalog_prompt_and_standard_generation_delivery(booth, monkeypatch, locale, ratio):
    app, calls = booth, []

    class CoffeeProvider(MockProvider):
        async def generate(self, photo, prompt, aspect_ratio, model, image_size, timeout, *,
                           complete_prompt=False, reference_images=()):
            # The scene uses the ordinary identity and delivery pipeline with no fixed style image.
            assert prompt.startswith(IDENTITY_INSTRUCTIONS)
            assert not complete_prompt and not reference_images
            assert photo == upload_copy(source)
            assert aspect_ratio == ratio and image_size == "2K"
            calls.append(prompt)
            return await super().generate(photo, prompt, aspect_ratio, model, image_size, timeout)

    monkeypatch.setattr(ai_worker, "make_provider", lambda _: CoffeeProvider(0))
    with TestClient(app, base_url=BASE) as client:
        photo_id, source = seed(app, client)
        catalog = client.get(URL, params={"asset_id": str(photo_id)}).json()
        ids = [theme["id"] for theme in catalog["themes"]]
        assert {"scientist", "tiny-world", "coffee-adventure"} <= set(ids)
        assert ids.index("coffee-adventure") == ids.index("tiny-world") + 1
        theme = next(item for item in catalog["themes"] if item["id"] == "coffee-adventure")
        assert theme["names"] == {"en": "Coffee Cup Adventure", "tr": "Kahve Fincanı Macerası"}
        assert "year_selection" not in theme
        thumbnail = client.get(theme["thumbnail"])
        assert thumbnail.status_code == 200 and "image/svg+xml" in thumbnail.headers["content-type"]
        with app.state.db() as db:
            template_prompt = db.get(AITemplate, "coffee-adventure").prompt
        request = body(photo_id, theme_id="coffee-adventure", locale=locale, output_format=ratio)
        response = client.post(URL, headers=HEADERS, json=request)
        assert response.status_code == 202
        job_id = UUID(response.json()["id"])
        assert client.post(URL, headers=HEADERS, json=request).json()["id"] == str(job_id)
        assert drain(app) == job_id
        assert calls == [IDENTITY_INSTRUCTIONS + template_prompt]
        assert client.get(f"{URL}/jobs/{job_id}").json()["state"] == "completed"
        result = client.get(f"{URL}/{job_id}/download").content
        assert client.get(f"{URL}/{job_id}/preview").content == result
        with Image.open(BytesIO(result)) as image:
            assert image.size == ((1800, 1200) if ratio == "3:2" else (1200, 1800))
            assert image.info["dpi"] == (300, 300)
        assert asset_path(app.state.settings.data_root, "originals", photo_id).read_bytes() == source
        with app.state.db() as db:
            job = db.get(AIJob, job_id)
            assert job.template_id == "coffee-adventure" and job.reference_sha256 is None
            assert job.prompt == calls[0] and job.locale == locale and job.year is None
