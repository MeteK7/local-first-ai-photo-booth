from io import BytesIO
from ipaddress import IPv4Interface
from types import SimpleNamespace
from urllib.parse import urlsplit
from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app import ai_worker, printing
from app.ai_photos import AIJob, AITemplate
from app.ai_providers import GeneratedImage, MockProvider, IDENTITY_INSTRUCTIONS, load_reference, upload_copy
from app.ai_theme_prompts import CROWD_PROMPT, CROWD_REFERENCE_SHA256
from app.delivery import CloudDelivery
from app.downloads import create_delivery_app
from app.media import asset_path
from app.photos import OriginalPhoto
from app.sessions import BoothSession
from test_ai_jobs import booth, body, drain, seed, URL
from test_foundation import BASE, HEADERS, settings

pytestmark = pytest.mark.postgres


@pytest.mark.parametrize("ratio", ["2:3", "3:2"])
@pytest.mark.parametrize("file_print", [False, True])
def test_crowd_queue_native_download_qr_cloud_and_print(booth, monkeypatch, ratio, file_print):
    app = booth
    native_size = (1696, 2528) if ratio == "2:3" else (2528, 1696)
    print_size = (1200, 1800) if ratio == "2:3" else (1800, 1200)
    class RecordingMock(MockProvider):
        async def generate(self, photo, prompt, aspect_ratio, model, image_size, timeout, *, complete_prompt=False, reference_images=()):
            assert complete_prompt and prompt == CROWD_PROMPT
            assert IDENTITY_INSTRUCTIONS not in prompt
            assert reference_images == (load_reference(CROWD_REFERENCE_SHA256),)
            assert photo == upload_copy(source, app.state.settings.ai_input_max_edge)
            assert model == app.state.settings.ai_model
            assert aspect_ratio == ratio and image_size == "2K"
            output = BytesIO()
            Image.new("RGB", native_size, "#947362").save(output, "PNG")
            return GeneratedImage(output.getvalue())
    monkeypatch.setattr(ai_worker, "make_provider", lambda _: RecordingMock(0))
    with TestClient(app, base_url=BASE) as client:
        with app.state.db.begin() as db:
            theme = db.get(AITemplate, "crowd-portrait")
            previous_enabled = theme.enabled
            theme.enabled = True
        try:
            photo, source = seed(app, client)
            catalog = client.get(URL, params={"asset_id": str(photo)}).json()
            theme = next(item for item in catalog["themes"] if item["id"] == "crowd-portrait")
            assert theme["names"] == {"en": "Crowd Portrait", "tr": "Kalabalıktan Portre"}
            assert client.get(theme["thumbnail"]).status_code == 200
            job = client.post(URL, headers=HEADERS, json=body(photo, theme_id="crowd-portrait", output_format=ratio)).json()
            assert str(drain(app)) == job["id"]
            master = client.get(f"{URL}/{job['id']}/download").content
            with Image.open(BytesIO(master)) as image:
                assert image.size == native_size
            assert client.get(f"{URL}/{job['id']}/preview").content == master
            assert asset_path(app.state.settings.data_root, "originals", photo).read_bytes() == source
            with app.state.db() as db:
                saved = db.get(AIJob, UUID(job["id"]))
                assert (saved.width, saved.height) == native_size
                assert saved.prompt == CROWD_PROMPT
                assert saved.reference_sha256 == CROWD_REFERENCE_SHA256
            interface = IPv4Interface("192.168.42.7/24")
            app.state.download_base = f"http://{interface.ip}:8001"
            link = client.post("/api/sessions/current/photos/phone-links", headers=HEADERS,
                               json={"asset_id": job["id"], "kind": "effect"}).json()
            delivery = create_delivery_app(app.state.settings.model_copy(update={"download_bind": interface}), app.state.db)
            with TestClient(delivery, base_url=app.state.download_base, client=("192.168.42.50", 55000)) as phone:
                assert phone.get(urlsplit(link["url"]).path).content == master
            uploaded = []
            service = SimpleNamespace(sessions=app.state.db, allow_test_uploads=False,
                storage=SimpleNamespace(name="google-drive"),
                prepare_cloud=lambda session, kind, asset, path: (uploaded.append(path.read_bytes()), "https://example.invalid/file")[1])
            token = client.cookies.get("booth_customer")
            CloudDelivery(service).prepare(SimpleNamespace(app=app), token, "effect", UUID(job["id"]))
            assert uploaded == [master]
            if file_print:
                with app.state.db.begin() as db:
                    owner = db.get(BoothSession, db.get(OriginalPhoto, photo).session_id)
                    owner.is_test, owner.test_config = True, {"real_printing": False}
            app.state.settings.printer_name = "mock-printer"
            monkeypatch.setattr(printing, "printer_configured", lambda _: True)
            sent = []
            def spool(job, path, layout, settings=None):
                with Image.open(path) as image:
                    sent.append(image.size)
                return printing.SpoolResult(printing.PrintState.SENT, "Printed")
            monkeypatch.setattr(printing, "windows_job", spool)
            response = client.post("/api/sessions/current/photos/print-jobs", headers=HEADERS,
                                   json={"asset_id": job["id"], "kind": "effect"})
            assert response.status_code == 202
            printing.process_print_queue(app.state.settings, app.state.db)
            if file_print:
                assert sent == []
                with Image.open(asset_path(app.state.settings.data_root, "test-prints", UUID(response.json()["id"]))) as image:
                    assert image.size == print_size
            else:
                assert sent == [print_size]
        finally:
            with app.state.db.begin() as db:
                db.get(AITemplate, "crowd-portrait").enabled = previous_enabled
