import asyncio
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from io import BytesIO
from ipaddress import IPv4Interface
from urllib.parse import urlsplit
from uuid import UUID, uuid4
from time import monotonic, sleep

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from pydantic import SecretStr
from sqlalchemy import func, select

from app import ai_worker, main, printing
from app.ai_photos import AIJob, AITemplate, AIUsage, CONSENT_VERSION, day_count, usage_day
from app.ai_providers import AIFailure, MockProvider, upload_copy
from app.config import Settings
from app.downloads import create_delivery_app
from app.media import asset_path, save_original
from app.photos import OriginalPhoto
from app.sessions import BoothSession, State
from test_foundation import BASE, HEADERS, settings  # Reuse guarded photobooth_test setup.

pytestmark = pytest.mark.postgres
URL = "/api/sessions/current/photos/ai"


@asynccontextmanager
async def idle_worker(*args):
    yield


@pytest.fixture
def booth(settings, monkeypatch):
    cfg = settings.model_copy(update={"ai_provider": "mock", "ai_mock_preview": True,
        "ai_mock_delay_seconds": 0, "ai_max_generations_per_day": 100_000})
    monkeypatch.setattr(main, "ai_worker", idle_worker)
    monkeypatch.setattr(main, "creative_worker", idle_worker)
    monkeypatch.setattr(main, "print_worker", idle_worker)
    return main.create_app(cfg)


def seed(app, client, *, color="#9a7654", orientation=1):
    session_id = UUID(client.post("/api/sessions", headers=HEADERS).json()["id"])
    stream = BytesIO()
    exif = Image.Exif()
    exif[270], exif[274] = "PRIVATE CAMERA", orientation
    with Image.new("RGB", (3000, 2000), color) as image:
        image.save(stream, "JPEG", exif=exif)
    source, photo_id = stream.getvalue(), uuid4()
    save_original(app.state.settings.data_root, photo_id, source)
    with app.state.db.begin() as db:
        db.add(OriginalPhoto(id=photo_id, session_id=session_id, request_id=uuid4(),
            captured_at=datetime.now(UTC), byte_size=len(source), width=3000, height=2000))
    return photo_id, source


def body(photo_id, **overrides):
    return {"asset_id": str(photo_id), "theme_id": "scientist", "request_id": str(uuid4()),
            "consent": True, "consent_version": CONSENT_VERSION, "consent_provider": "mock", **overrides}


def drain(app):
    job = ai_worker.claim(app.state.db)
    assert job is not None
    asyncio.run(ai_worker.process(app.state.settings, app.state.db, job))
    return job.id


def test_consent_ownership_idempotency_async_selected_input_and_existing_delivery(booth, monkeypatch):
    app, cfg = booth, booth.state.settings
    with TestClient(app, base_url=BASE) as owner, TestClient(app, base_url=BASE) as other:
        photo_id, source = seed(app, owner)
        seed(app, owner, color="blue")  # Must never be included in the upload.
        seed(app, other)
        for consent in (False, "true", 1):
            assert owner.post(URL, json=body(photo_id, consent=consent), headers=HEADERS).status_code == 422
        assert owner.post(URL, json=body(photo_id, consent_version="old"), headers=HEADERS).status_code == 422
        assert owner.post(URL, json=body(photo_id, consent_provider="gemini"), headers=HEADERS).status_code == 422
        assert other.post(URL, json=body(photo_id), headers=HEADERS).status_code == 404
        request = body(photo_id)
        response = owner.post(URL, json=request, headers=HEADERS)
        assert response.status_code == 202
        job = response.json()
        assert job["state"] == "queued"
        assert owner.post(URL, json=request, headers=HEADERS).json()["id"] == job["id"]
        assert owner.post(URL, json=body(photo_id), headers=HEADERS).status_code == 409
        assert other.get(f"{URL}/jobs/{job['id']}").status_code == 404
        assert owner.get(f"{URL}/{job['id']}/preview").status_code == 404
        with app.state.db() as db:
            assert db.scalar(select(func.count()).select_from(AIUsage).where(AIUsage.job_id == UUID(job["id"]))) == 0
        class RecordingMock(MockProvider):
            async def generate(self, photo, *args):
                assert app.state.db.kw["bind"].pool.checkedout() == 0
                assert photo == upload_copy(source)
                with Image.open(BytesIO(photo)) as image:
                    assert max(image.size) == 2048 and not image.getexif()
                return await super().generate(photo, *args)
        monkeypatch.setattr(ai_worker, "make_provider", lambda _: RecordingMock(0))
        assert str(drain(app)) == job["id"]
        result = owner.get(f"{URL}/jobs/{job['id']}").json()
        assert result["state"] == "completed"
        final = owner.get(f"{URL}/{job['id']}/download").content
        with Image.open(BytesIO(final)) as image:
            assert image.size == (1800, 1200) and image.info["dpi"] == (300, 300)
        assert asset_path(cfg.data_root, "originals", photo_id).read_bytes() == source
        with app.state.db() as db:
            usage = db.scalar(select(AIUsage).where(AIUsage.job_id == UUID(job["id"])))
            assert usage.provider == "mock" and usage.outcome == "completed"
            assert not {"photo", "image", "prompt"} & set(AIUsage.__table__.columns.keys())
        # Existing QR and printer APIs accept the completed AI job as their existing effect kind.
        interface = IPv4Interface("192.168.42.7/24")
        app.state.download_base = f"http://{interface.ip}:8001"
        link = owner.post("/api/sessions/current/photos/phone-links", json={"asset_id": job["id"], "kind": "effect"}, headers=HEADERS)
        assert link.status_code < 300
        delivery = create_delivery_app(cfg.model_copy(update={"download_bind": interface}), app.state.db)
        with TestClient(delivery, base_url=app.state.download_base, client=("192.168.42.50", 55000)) as phone:
            assert phone.get(urlsplit(link.json()["url"]).path).content == final
        cfg.printer_name = "mock-printer"
        monkeypatch.setattr(printing, "printer_configured", lambda _: True)
        sent = []
        def spool(job, path, layout, settings=None):
            sent.append(path.read_bytes())
            return printing.SpoolResult(printing.PrintState.SENT, "Printed")
        monkeypatch.setattr(printing, "windows_job", spool)
        assert owner.post("/api/sessions/current/photos/print-jobs", json={"asset_id": job["id"], "kind": "effect"}, headers=HEADERS).status_code == 202
        printing.process_print_queue(cfg, app.state.db)
        assert final in sent


def test_theme_configuration_disable_and_exif_orientation(booth):
    app = booth
    with TestClient(app, base_url=BASE) as client:
        photo_id, _ = seed(app, client, orientation=6)
        catalog = client.get(URL, params={"asset_id": str(photo_id)}).json()
        assert {theme["id"] for theme in catalog["themes"]} >= {"superhero", "scientist", "astronaut", "red-carpet", "tiny-world"}
        assert all(theme["names"]["tr"] for theme in catalog["themes"])
        assert client.get(catalog["themes"][0]["thumbnail"]).status_code == 200
        assert client.post(URL, json=body(photo_id, theme_id="cinematic-portrait"), headers=HEADERS).status_code == 404
        queued = client.post(URL, json=body(photo_id), headers=HEADERS).json()
        assert queued["aspect_ratio"] == "2:3"
        drain(app)
        final = client.get(f"{URL}/{queued['id']}/download").content
        with Image.open(BytesIO(final)) as image:
            assert image.size == (1200, 1800)


def test_time_machine_year_is_saved_delivered_to_provider_and_restored(booth, monkeypatch):
    app, prompts = booth, []

    class RecordingMock(MockProvider):
        async def generate(self, photo, prompt, *args):
            prompts.append(prompt)
            return await super().generate(photo, prompt, *args)

    monkeypatch.setattr(ai_worker, "make_provider", lambda _: RecordingMock(0))
    with TestClient(app, base_url=BASE) as client:
        photo_id, source = seed(app, client)
        catalog = client.get(URL, params={"asset_id": str(photo_id)}).json()
        theme = next(theme for theme in catalog["themes"] if theme["id"] == "time-machine")
        assert theme["names"] == {"en": "Time Machine", "tr": "Zaman Makinesi"}
        assert theme["year_selection"]["min"] == 1920
        assert theme["year_selection"]["max"] == datetime.now(UTC).year
        assert client.get(theme["thumbnail"]).status_code == 200
        for year in (None, 1919, datetime.now(UTC).year + 1, "1987", 1987.5, True):
            assert client.post(URL, json=body(photo_id, theme_id="time-machine", year=year), headers=HEADERS).status_code == 422
        assert client.post(URL, json=body(photo_id, year=1987), headers=HEADERS).status_code == 422
        request = body(photo_id, theme_id="time-machine", year=1987)
        queued = client.post(URL, json=request, headers=HEADERS)
        assert queued.status_code == 202
        job = queued.json()
        assert job["year"] == 1987
        assert client.post(URL, json=request, headers=HEADERS).json()["id"] == job["id"]
        assert client.post(URL, json={**request, "year": 1950}, headers=HEADERS).status_code == 409
        assert client.post(URL, json={**request, "theme_id": "astronaut", "year": None}, headers=HEADERS).status_code == 409
        with app.state.db() as db:
            saved = db.get(AIJob, UUID(job["id"]))
            assert saved.year == 1987
            assert "year 1987" in saved.prompt and "colour film snapshot" in saved.prompt
            assert "Edit only the person" not in saved.prompt
            assert "Rebuild the environment for 1987" in saved.prompt
            saved_prompt = saved.prompt
        drain(app)
        assert prompts == [saved_prompt]
        result = client.get(f"{URL}/jobs/{job['id']}").json()
        assert result["state"] == "completed" and result["year"] == 1987
        restored = client.get(URL, params={"asset_id": str(photo_id)}).json()["jobs"]
        assert restored[0]["year"] == 1987
        assert client.get(f"{URL}/{job['id']}/download").status_code == 200
        assert asset_path(app.state.settings.data_root, "originals", photo_id).read_bytes() == source


def test_regenerations_count_across_photos_and_original_survives_failure(booth, monkeypatch):
    app = booth
    app.state.settings.ai_max_generations_per_session = 2
    class Refusal(MockProvider):
        async def generate(self, *args): raise AIFailure("refused")
    monkeypatch.setattr(ai_worker, "make_provider", lambda _: Refusal(0))
    with TestClient(app, base_url=BASE) as client:
        photo_id, source = seed(app, client)
        second_id, _ = seed(app, client)
        for photo in (photo_id, second_id):
            queued = client.post(URL, json=body(photo), headers=HEADERS).json()
            drain(app)
            status = client.get(f"{URL}/jobs/{queued['id']}").json()
            assert status["state"] == "failed"
            assert status["messages"][0]["key"] == "ai.status.refused"
        assert client.post(URL, json=body(photo_id), headers=HEADERS).status_code == 429
        assert client.get(URL, params={"asset_id": str(photo_id)}).json()["remaining"] == 0
        assert client.get(f"/api/sessions/current/photos/{photo_id}/download").content == source


def test_daily_reservations_and_attempts_are_bounded(booth, monkeypatch):
    app = booth
    with app.state.db() as db:
        before = day_count(db, app.state.settings, datetime.now(UTC))
    app.state.settings.ai_max_generations_per_day = before + 1
    with TestClient(app, base_url=BASE) as first, TestClient(app, base_url=BASE) as second:
        first_id, _ = seed(app, first)
        second_id, _ = seed(app, second)
        assert first.post(URL, json=body(first_id), headers=HEADERS).status_code == 202
        assert second.post(URL, json=body(second_id), headers=HEADERS).status_code == 429
        drain(app)


@pytest.mark.parametrize(("code", "retryable", "expected"), [("unavailable", True, 2), ("refused", False, 1), ("timeout", False, 1)])
def test_bounded_retries_and_sanitized_failures(booth, monkeypatch, code, retryable, expected):
    app, calls = booth, []
    class Failure(MockProvider):
        async def generate(self, *args):
            calls.append(1)
            raise AIFailure(code, retryable)
    monkeypatch.setattr(ai_worker, "make_provider", lambda _: Failure(0))
    with TestClient(app, base_url=BASE) as client:
        photo_id, original = seed(app, client)
        job = client.post(URL, json=body(photo_id), headers=HEADERS).json()
        drain(app)
        assert len(calls) == expected
        with app.state.db() as db:
            assert db.scalar(select(func.count()).select_from(AIUsage).where(AIUsage.job_id == UUID(job["id"]))) == expected
        assert client.get(f"{URL}/jobs/{job['id']}").json()["messages"][0]["key"] == f"ai.status.{code}"
        assert asset_path(app.state.settings.data_root, "originals", photo_id).read_bytes() == original


def test_timeout_recovery_does_not_resend_and_canceled_sessions_do_not_upload(booth, monkeypatch):
    app = booth
    class Never(MockProvider):
        async def generate(self, *args): pytest.fail("Expired or canceled work must never upload")
    monkeypatch.setattr(ai_worker, "make_provider", lambda _: Never(0))
    with TestClient(app, base_url=BASE) as client:
        photo_id, source = seed(app, client)
        queued = client.post(URL, json=body(photo_id), headers=HEADERS).json()
        claimed = ai_worker.claim(app.state.db)
        assert claimed.id == UUID(queued["id"])
        with app.state.db.begin() as db:
            db.get(AIJob, claimed.id).deadline_at = datetime.now(UTC) - timedelta(seconds=1)
        assert ai_worker.claim(app.state.db) is None
        assert client.get(f"{URL}/jobs/{claimed.id}").json()["state"] == "interrupted"
        second = client.post(URL, json=body(photo_id), headers=HEADERS).json()
        client.post("/api/sessions/current/finish", json={"state": "canceled"}, headers=HEADERS).raise_for_status()
        assert ai_worker.claim(app.state.db) is None
        with app.state.db() as db:
            assert db.get(AIJob, UUID(second["id"])).state == "canceled"
        assert asset_path(app.state.settings.data_root, "originals", photo_id).read_bytes() == source


def test_no_key_or_offline_ai_does_not_affect_classic(booth, monkeypatch):
    app = booth
    app.state.settings.ai_mock_preview = False
    with TestClient(app, base_url=BASE) as client:
        photo_id, source = seed(app, client)
        assert client.get(URL, params={"asset_id": str(photo_id)}).json()["enabled"] is False
        assert client.post(URL, json=body(photo_id), headers=HEADERS).status_code == 404
        app.state.settings.ai_mock_preview = True
        async def offline(_): return False, "offline"
        monkeypatch.setattr("app.ai_photos.available", offline)
        assert client.post(URL, json=body(photo_id), headers=HEADERS).json()["messages"][0]["key"] == "ai.offline"
        assert client.get(f"/api/sessions/current/photos/{photo_id}/download").content == source


def test_queued_job_survives_restart_and_real_worker_completes_with_mock(booth, monkeypatch):
    app = booth
    with TestClient(app, base_url=BASE) as client:
        photo_id, source = seed(app, client)
        token = client.cookies.get("booth_customer")
        queued = client.post(URL, json=body(photo_id), headers=HEADERS).json()
    monkeypatch.setattr(main, "ai_worker", ai_worker.ai_worker)
    restarted = main.create_app(app.state.settings)
    with TestClient(restarted, base_url=BASE) as client:
        client.cookies.set("booth_customer", token, path="/api/sessions")
        deadline = monotonic() + 5
        while monotonic() < deadline:
            response = client.get(f"{URL}/jobs/{queued['id']}").json()
            if response["state"] == "completed":
                break
            sleep(.05)
        assert response["state"] == "completed"
        assert client.get(f"/api/sessions/current/photos/{photo_id}/download").content == source


def test_hard_timeout_records_one_attempt_without_automatic_retry(booth, monkeypatch):
    app = booth
    class Slow(MockProvider):
        async def generate(self, *args):
            await asyncio.sleep(5)
            pytest.fail("The hard timeout must cancel the request")
    monkeypatch.setattr(ai_worker, "make_provider", lambda _: Slow(0))
    monkeypatch.setattr(ai_worker, "upload_copy", lambda *_: b"prepared offline test image")
    with TestClient(app, base_url=BASE) as client:
        photo_id, _ = seed(app, client)
        queued = client.post(URL, json=body(photo_id), headers=HEADERS).json()
        job = ai_worker.claim(app.state.db)
        job.deadline_at = datetime.now(UTC) + timedelta(seconds=.5)
        asyncio.run(ai_worker.process(app.state.settings, app.state.db, job))
        status = client.get(f"{URL}/jobs/{queued['id']}").json()
        assert status["state"] == "failed" and status["messages"][0]["key"] == "ai.status.timeout"
        with app.state.db() as db:
            calls = list(db.scalars(select(AIUsage).where(AIUsage.job_id == job.id)))
            assert len(calls) == 1 and calls[0].outcome == "timeout"


def test_session_ended_during_inference_does_not_publish_result(booth, monkeypatch):
    app = booth
    class Ending(MockProvider):
        async def generate(self, *args):
            with app.state.db.begin() as db:
                original = db.get(OriginalPhoto, photo_id)
                db.get(BoothSession, original.session_id).finish(State.CANCELED, datetime.now(UTC))
            return await super().generate(*args)
    monkeypatch.setattr(ai_worker, "make_provider", lambda _: Ending(0))
    with TestClient(app, base_url=BASE) as client:
        photo_id, source = seed(app, client)
        queued = client.post(URL, json=body(photo_id), headers=HEADERS).json()
        drain(app)
        with app.state.db() as db:
            assert db.get(AIJob, UUID(queued["id"])).state == "canceled"
        assert not asset_path(app.state.settings.data_root, "ai-generated", UUID(queued["id"])).exists()
        assert asset_path(app.state.settings.data_root, "originals", photo_id).read_bytes() == source


def test_mock_consent_cannot_authorize_a_later_live_provider(booth, monkeypatch):
    app = booth
    with TestClient(app, base_url=BASE) as client:
        photo_id, _ = seed(app, client)
        app.state.settings.ai_provider = "auto"
        app.state.settings.gemini_api_key = SecretStr("fake-test-key")
        # Rejection occurs before connectivity probing or queueing any work.
        response = client.post(URL, json=body(photo_id, consent_provider="mock"), headers=HEADERS)
        assert response.status_code == 422
        assert response.json()["messages"][0]["key"] == "ai.status.consent"
        with app.state.db() as db:
            assert db.scalar(select(func.count()).select_from(AIJob).where(AIJob.original_id == photo_id)) == 0


def test_daily_api_cap_also_blocks_an_automatic_retry(booth, monkeypatch):
    app, calls = booth, []
    class Rejected(MockProvider):
        async def generate(self, *args):
            calls.append(1)
            raise AIFailure("unavailable", retryable=True)
    monkeypatch.setattr(ai_worker, "make_provider", lambda _: Rejected(0))
    with TestClient(app, base_url=BASE) as client:
        photo_id, _ = seed(app, client)
        queued = client.post(URL, json=body(photo_id), headers=HEADERS).json()
        with app.state.db() as db:
            actual_calls = db.scalar(select(func.count()).select_from(AIUsage).where(
                AIUsage.started_at >= usage_day(app.state.settings, datetime.now(UTC)), AIUsage.is_test.is_(False))) or 0
        app.state.settings.ai_max_generations_per_day = actual_calls + 1
        drain(app)
        assert len(calls) == 1
        assert client.get(f"{URL}/jobs/{queued['id']}").json()["messages"][0]["key"] == "ai.status.limit"


def test_provider_diagnostic_is_saved_without_content_and_uses_friendly_message(booth, monkeypatch, caplog):
    app = booth
    class InvalidRequest(MockProvider):
        async def generate(self, *args):
            from app.ai_providers import rejected_request
            raise rejected_request(400, b'{"error":{"message":"Unknown field response_format PRIVATE_IMAGE fake-secret"}}')
    monkeypatch.setattr(ai_worker, "make_provider", lambda _: InvalidRequest(0))
    with TestClient(app, base_url=BASE) as client:
        photo_id, source = seed(app, client)
        queued = client.post(URL, json=body(photo_id), headers=HEADERS).json()
        drain(app)
        status = client.get(f"{URL}/jobs/{queued['id']}").json()
        assert status["messages"][0]["key"] == "ai.status.request"
        with app.state.db() as db:
            detail = db.get(AIJob, UUID(queued["id"])).detail
            assert "request_config; HTTP 400" in detail
            assert "PRIVATE_IMAGE" not in detail and "fake-secret" not in detail
        assert "category=request_config, http=400" in caplog.text
        assert "PRIVATE_IMAGE" not in caplog.text and "fake-secret" not in caplog.text
        assert asset_path(app.state.settings.data_root, "originals", photo_id).read_bytes() == source


@pytest.mark.parametrize("orientation,ratio,size",[(1,"3:2",(3840,2560)),(8,"2:3",(2560,3840))])
def test_one_in_a_million_snapshot_high_resolution_and_existing_delivery(booth,monkeypatch,orientation,ratio,size):
    from app import crowd_portrait
    app=booth
    calls=[]
    class RecordingMock(MockProvider):
        async def generate(self,photo,prompt,aspect_ratio,model,image_size,timeout):
            calls.append((prompt,aspect_ratio,image_size))
            return await super().generate(photo,prompt,aspect_ratio,model,image_size,timeout)
    monkeypatch.setattr(ai_worker,"make_provider",lambda _:RecordingMock(0))
    with TestClient(app,base_url=BASE) as client:
        photo,original=seed(app,client,orientation=orientation)
        catalog=client.get(URL,params={"asset_id":str(photo)}).json()
        theme=next(t for t in catalog["themes"] if t["id"]==crowd_portrait.THEME_ID)
        assert theme["names"]=={"en":"One in a Million","tr":"Milyonda Bir"}
        assert client.get(theme["thumbnail"]).status_code==200
        request=body(photo,theme_id=crowd_portrait.THEME_ID)
        submitted=client.post(URL,json=request,headers=HEADERS).raise_for_status().json()
        with app.state.db() as db:
            job=db.get(AIJob,UUID(submitted["id"]))
            assert job.image_size=="4K" and job.aspect_ratio==ratio
            assert job.prompt_version==crowd_portrait.PROMPT_VERSION
            assert job.prompt.startswith(crowd_portrait.IDENTITY_INSTRUCTIONS)
            assert "natural skin texture" not in job.prompt
        assert str(drain(app))==submitted["id"]
        assert calls[0][1:]==(ratio,"4K")
        preview=client.get(URL+"/"+submitted["id"]+"/preview").raise_for_status().content
        downloaded=client.get(URL+"/"+submitted["id"]+"/download").raise_for_status().content
        assert preview==downloaded
        with Image.open(BytesIO(downloaded)) as image: assert image.size==size
        assert asset_path(app.state.settings.data_root,"originals",photo).read_bytes()==original
        interface=IPv4Interface("192.168.42.7/24")
        app.state.download_base=f"http://{interface.ip}:8001"
        link=client.post("/api/sessions/current/photos/phone-links",json={"asset_id":submitted["id"],"kind":"effect"},headers=HEADERS).raise_for_status().json()
        delivery=create_delivery_app(app.state.settings.model_copy(update={"download_bind":interface}),app.state.db)
        with TestClient(delivery,base_url=app.state.download_base,client=("192.168.42.50",55000)) as phone:
            assert phone.get(urlsplit(link["url"]).path).content==downloaded
        app.state.settings.printer_name="mock-printer"
        monkeypatch.setattr(printing,"printer_configured",lambda _:True)
        sent=[]
        def spool(job,path,layout,settings=None):
            sent.append(path.read_bytes());return printing.SpoolResult(printing.PrintState.SENT,"Printed")
        monkeypatch.setattr(printing,"windows_job",spool)
        assert client.post("/api/sessions/current/photos/print-jobs",json={"asset_id":submitted["id"],"kind":"effect"},headers=HEADERS).status_code==202
        printing.process_print_queue(app.state.settings,app.state.db)
        assert downloaded in sent
