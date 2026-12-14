from datetime import UTC, date, datetime, timedelta
from io import BytesIO
from secrets import token_urlsafe
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import delete, func, select
from sqlalchemy.orm import sessionmaker

from app import admin_sessions
from app.admin import AdminUser
from app.admin_sessions import date_bounds
from app.ai_photos import AIJob
from app.delivery import CloudPhoto
from app.camera import CameraFailure, CameraStatus
from app.creative import CreativeResult
from app.downloads import DownloadLink
from app.main import create_app
from app.media import prepare_storage, save_jpeg
from app.photos import Filmstrip, OriginalPhoto
from app.printing import PrintJob
from app.security import hash_password
from app.session_operations import SessionOperation, remember_operation
from app.sessions import BoothSession
from test_foundation import BASE, HEADERS, settings

NOW = datetime(2091, 1, 2, 15, 0, tzinfo=UTC)
URL = "/api/admin/sessions"


def test_reporting_calendar_boundaries_and_dst():
    start, end = date_bounds("today", "Europe/Istanbul", NOW)
    assert start == datetime(2091, 1, 1, 21, tzinfo=UTC)
    assert end == datetime(2091, 1, 2, 21, tzinfo=UTC)
    for period, days in (("last7", 7), ("last30", 30)):
        start, end = date_bounds(period, "Europe/Istanbul", NOW)
        assert end - start == timedelta(days=days)
    start, end = date_bounds("custom", "America/New_York", NOW, date(2026, 3, 8), date(2026, 3, 8))
    assert end - start == timedelta(hours=23)
    assert date_bounds("all", "Europe/Istanbul", NOW) == (None, None)
    with pytest.raises(Exception):
        date_bounds("custom", "Europe/Istanbul", NOW, date(2091, 2, 1), date(2091, 1, 1))


@pytest.fixture
def reporting(settings, monkeypatch):
    class Clock(datetime):
        @classmethod
        def now(cls, tz=None):
            return NOW if tz else NOW.replace(tzinfo=None)
    monkeypatch.setattr(admin_sessions, "datetime", Clock)
    app = create_app(settings)
    # Every application transaction is a savepoint under this test's rollback.
    # No reporting fixture records survive, and no existing test data is deleted.
    engine = app.state.db.kw["bind"]
    connection = engine.connect()
    transaction = connection.begin()
    app.state.db = sessionmaker(connection, expire_on_commit=False, join_transaction_mode="create_savepoint",
                               info={"kiosk": app.state.kiosk})
    prepare_storage(settings.data_root)
    username, password = f"report-{uuid4()}", token_urlsafe(24)
    with app.state.db.begin() as db:
        db.add(AdminUser(username=username, password_hash=hash_password(password)))
    client = TestClient(app, base_url=BASE)
    assert client.post("/api/admin/login", json={"username": username, "password": password}, headers=HEADERS).status_code == 200
    yield app, client
    client.close()
    transaction.rollback(); connection.close(); engine.dispose()


def seed_session(app, hour=10, *, day=2, state="completed", experience="single", captures=0, test=False, historical=False):
    started = datetime(2091, 1, day, hour - 3, 0, tzinfo=UTC) if hour >= 3 else datetime(2091, 1, day - 1, hour + 21, tzinfo=UTC)
    with app.state.db.begin() as db:
        session = BoothSession(id=uuid4(), access_digest=uuid4().hex, state=state, experience=experience,
            started_at=started, expires_at=started + timedelta(minutes=30),
            ended_at=None if state == "active" else started + timedelta(minutes=2),
            multi_photo_plan={"experience": "signature-strip", "count": 3, "layout": "vertical", "version": 1} if experience == "filmstrip" else None,
            is_test=test, reporting_version=None if historical else 1, interface_locale=None if historical else "tr")
        db.add(session); db.flush()
        photos = []
        for index in range(captures):
            photo = OriginalPhoto(id=uuid4(), session_id=session.id, request_id=uuid4(), capture_slot=None,
                captured_at=started + timedelta(seconds=index), byte_size=100, width=100, height=100, source="camera")
            db.add(photo); photos.append(photo.id)
        return session.id, photos


@pytest.mark.postgres
def test_server_filters_statistics_hourly_zeroes_and_pagination(reporting):
    app, client = reporting
    a, photos = seed_session(app, hour=0, captures=2)
    b, _ = seed_session(app, hour=17, experience="filmstrip", captures=3)
    expired, _ = seed_session(app, hour=10, state="active")
    active, _ = seed_session(app, hour=18, state="active")
    seed_session(app, hour=17, state="canceled")
    yesterday, _ = seed_session(app, hour=17, day=1)
    seed_session(app, hour=0, day=3)  # Exclusive end midnight.
    test_id, _ = seed_session(app, hour=17, captures=20, test=True)
    response = client.get(URL)
    assert response.status_code == 200, response.text
    report = response.json()
    assert report["summary"] == {"sessions": 5, "captures": 5, "single_captures": 2, "multi_captures": 3,
                                  "completed": 2, "completion_rate": 40.0}
    assert len(report["hourly"]) == 24
    assert sum(item["sessions"] for item in report["hourly"]) == 5
    assert report["hourly"][0]["sessions"] == 1 and report["hourly"][1]["sessions"] == 0
    assert report["peak_hours"] == [17] and report["peak_count"] == 2
    assert {row["status"] for row in report["history"]["items"]} == {"completed", "canceled", "expired", "active"}
    assert test_id not in [UUID(row["id"]) for row in report["history"]["items"]]
    filtered = client.get(URL, params={"q": str(b)[8:18], "experience": "filmstrip", "status": "completed"}).json()
    assert filtered["history"]["total"] == 1 and filtered["summary"] == report["summary"]
    assert filtered["history"]["items"][0]["captures"] == 3
    assert client.get(URL, params={"status": "expired"}).json()["history"]["items"][0]["id"] == str(expired)
    assert client.get(URL, params={"status": "active"}).json()["history"]["items"][0]["id"] == str(active)
    for _ in range(7):
        seed_session(app, hour=12)
    page = client.get(URL, params={"page": 3, "page_size": 5}).json()["history"]
    assert (page["page"], page["pages"], page["total"], len(page["items"])) == (3, 3, 12, 2)
    assert client.get(URL, params={"page": 999, "page_size": 10}).json()["history"]["page"] == 2
    assert client.get(URL, params={"period": "yesterday"}).json()["history"]["items"][0]["id"] == str(yesterday)
    custom = {"period": "custom", "from_date": "2091-01-01", "to_date": "2091-01-02"}
    assert client.get(URL, params=custom).json()["hourly"][17]["sessions"] == 3
    for query in ({"period": "custom"}, {"period": "custom", "from_date": "2091-01-03", "to_date": "2091-01-01"},
                  {"page_size": 7}, {"page_size": 5000}, {"page": 0}, {"q": "%"}, {"experience": "other"}):
        assert client.get(URL, params=query).status_code == 422


@pytest.mark.postgres
def test_details_historical_unknowns_real_outcomes_and_no_prepared_preview_inflation(reporting):
    app, client = reporting
    historical, _ = seed_session(app, historical=True)
    old = client.get(f"{URL}/{historical}").json()
    assert old["interface_locale"] is None and old["final_images"] is None
    assert {o["state"] for o in old["outcomes"].values()} == {"unavailable"}
    sid, photo_ids = seed_session(app, hour=17, experience="filmstrip", captures=3)
    strip_id = uuid4()
    with app.state.db.begin() as db:
        db.add(Filmstrip(id=strip_id, session_id=sid, created_at=NOW, byte_size=100, width=600, height=1800,
                         layout="vertical", fallback_reason=None))
        db.add(PrintJob(id=uuid4(), filmstrip_id=strip_id, copies=1, state="submitted", detail="Submitted",
                        printer="Fake", created_at=NOW, updated_at=NOW, is_test=False))
        for treatment in ("portrait-atlas", "parallel-portrait", "classic-filter"):
            db.add(CreativeResult(id=uuid4(), original_id=photo_ids[0], treatment=treatment, version=1,
                state="completed", detail="Ready", updated_at=NOW, byte_size=100, width=100, height=100))
    remember_operation(app.state.db, sid, ("qr",), "successful", NOW)
    remember_operation(app.state.db, sid, ("qr",), "failed", NOW - timedelta(seconds=1))
    details = client.get(f"{URL}/{sid}").json()
    assert details["captures"] == 3 and details["retakes"] == 0 and details["final_images"] == 1
    assert details["outcomes"]["printing"]["state"] == "job_submitted"
    assert details["outcomes"]["qr"]["state"] == "link_created"
    assert details["outcomes"]["photography"]["state"] == "successful"
    assert details["outcomes"]["ai"]["state"] == "not_requested"
    assert details["outcomes"]["cloud"]["state"] == "not_requested"
    single, _ = seed_session(app, captures=3)
    assert client.get(f"{URL}/{single}").json()["retakes"] == 2
    test, _ = seed_session(app, test=True)
    assert client.get(f"{URL}/{test}").status_code == 404
    assert client.get(f"{URL}/{uuid4()}").status_code == 404
    client.post("/api/admin/logout", headers=HEADERS)
    assert client.get(URL).status_code == 401
    assert client.get(f"{URL}/{sid}").status_code == 401


@pytest.mark.postgres
def test_customer_capture_retries_language_and_final_selection_are_preserved(reporting):
    app, client = reporting
    class Camera:
        fail = True
        def capture(self, owner):
            if self.fail:
                raise CameraFailure("The camera is disconnected.")
            stream = BytesIO(); Image.new("RGB", (100, 100), "blue").save(stream, "JPEG"); return stream.getvalue()
        def status(self):
            return CameraStatus(state="ready")
    app.state.camera = Camera()
    session = client.post("/api/sessions", json={"experience": "single", "locale": "tr"}, headers=HEADERS).json()
    sid, request_id = session["id"], str(uuid4())
    path = "/api/sessions/current/photos"
    assert client.post(path, json={"request_id": request_id}, headers=HEADERS).status_code == 503
    assert client.get(f"{URL}/{sid}").json()["outcomes"]["photography"]["state"] == "failed"
    app.state.camera.fail = False
    first = client.post(path, json={"request_id": request_id}, headers=HEADERS)
    assert first.status_code == 201, first.text
    photo = first.json()
    assert client.post(path, json={"request_id": request_id}, headers=HEADERS).json()["id"] == photo["id"]
    assert client.get(f"{URL}/{sid}").json()["captures"] == 1
    assert client.get(f"{URL}/{sid}").json()["final_images"] == 0
    assert client.get(f"{path}/{photo['id']}/preview").status_code == 200
    assert client.get(f"{URL}/{sid}").json()["final_images"] == 0
    for _ in range(2):
        assert client.get(f"{path}/{photo['id']}/download").status_code == 200
    assert client.get(f"{URL}/{sid}").json()["final_images"] == 1
    creative_id = uuid4()
    with app.state.db.begin() as db:
        db.add(CreativeResult(id=creative_id, original_id=UUID(photo['id']), treatment="classic-filter", version=1,
            state="completed", detail="Ready", updated_at=NOW, byte_size=100, width=100, height=100))
    stream = BytesIO(); Image.new("RGB", (100, 100), "blue").save(stream, "JPEG")
    save_jpeg(app.state.settings.data_root, "processed", creative_id, stream.getvalue())
    assert client.get(f"{path}/creative/{creative_id}/preview").status_code == 200
    assert client.get(f"{URL}/{sid}").json()["final_images"] == 1
    for _ in range(2):
        assert client.get(f"{path}/creative/{creative_id}/download").status_code == 200
    assert client.get(f"{URL}/{sid}").json()["final_images"] == 2
    app.state.download_base = "http://192.168.1.50:8001"
    app.state.qr_delivery.mode = lambda *args: "local"
    link = client.post(f"{path}/phone-links", headers=HEADERS, json={"asset_id": photo['id'], "kind": "original"})
    assert link.status_code == 201, link.text
    with app.state.db.begin() as db:
        db.execute(delete(DownloadLink).where(DownloadLink.original_id == UUID(photo['id'])))
    assert client.get(f"{URL}/{sid}").json()["outcomes"]["qr"]["state"] == "link_created"
    response = client.post("/api/sessions/current/finish", headers=HEADERS, json={"state": "completed", "locale": "en",
        "final_asset_id": photo["id"], "final_asset_kind": "original"})
    assert response.status_code == 200, response.text
    data = client.get(f"{URL}/{sid}").json()
    assert data["status"] == "completed" and data["interface_locale"] == "en" and data["final_images"] == 2
    assert data["outcomes"]["photography"]["state"] == "successful"
    with app.state.db() as db:
        assert db.scalar(select(func.count()).select_from(SessionOperation).where(SessionOperation.session_id == UUID(sid))) == 2


@pytest.mark.postgres
def test_independent_ai_print_cloud_and_qr_outcomes(reporting):
    app, client = reporting
    sid, photos = seed_session(app, captures=1)
    with app.state.db.begin() as db:
        for state in ("completed", "failed"):
            db.add(AIJob(id=uuid4(), original_id=photos[0], template_id="astronaut", provider="gemini",
                prompt="Test", sends_photo=True, consented_at=NOW, created_at=NOW, updated_at=NOW,
                state=state, detail="Test", is_test=False,
                width=100 if state == "completed" else None, height=100 if state == "completed" else None,
                byte_size=100 if state == "completed" else None))
        db.add(PrintJob(id=uuid4(), original_id=photos[0], copies=1, state="submitted", detail="Submitted",
            printer="Fake", created_at=NOW - timedelta(minutes=2), updated_at=NOW - timedelta(minutes=1), is_test=False))
        db.add(CloudPhoto(session_id=sid, kind="original", asset_id=photos[0], content_hash="a" * 64,
            provider="google-drive", account_id="test", file_id=str(uuid4()), folder_id="test", created_at=NOW,
            byte_size=100, uploaded_at=NOW, upload_status="uploaded", cloud_state="exists", sharing_status="restricted",
            last_error="qr.authorization", is_test=False))
    remember_operation(app.state.db, sid, ("qr",), "failed", NOW)
    remember_operation(app.state.db, sid, ("printing",), "failed", NOW)
    data = client.get(f"{URL}/{sid}").json()
    assert data["status"] == "completed"  # Lifecycle is independent of every operation below.
    assert data["outcomes"]["ai"] == {"state": "mixed", "counts": {"completed": 1, "failed": 1}}
    assert data["outcomes"]["printing"] == {"state": "mixed", "counts": {"submitted": 1}}
    assert data["outcomes"]["cloud"]["state"] == "successful"  # Upload succeeded; sharing did not.
    assert data["outcomes"]["qr"]["state"] == "failed"
    assert data["final_images"] == 2  # One saved AI image and one distinct original output.


@pytest.mark.postgres
def test_empty_periods_peak_ties_and_pending_cloud_are_not_failed(reporting):
    app, client = reporting
    empty = client.get(URL, params={"period": "custom", "from_date": "2091-02-01", "to_date": "2091-02-01"}).json()
    assert empty["summary"]["sessions"] == 0 and empty["summary"]["completion_rate"] is None
    assert empty["history"]["total"] == 0 and empty["peak_hours"] == []
    assert all(bucket["sessions"] == 0 for bucket in empty["hourly"])
    seed_session(app, hour=16)
    sid, photos = seed_session(app, hour=18, state="active", captures=1)
    assert client.get(URL).json()["peak_hours"] == [16, 18]
    with app.state.db.begin() as db:
        db.add(CloudPhoto(session_id=sid, kind="original", asset_id=photos[0], content_hash="b" * 64,
            provider="google-drive", account_id="test", file_id=str(uuid4()), folder_id="test", created_at=NOW,
            byte_size=100, upload_status="reserved", is_test=False))
    assert client.get(f"{URL}/{sid}").json()["outcomes"]["cloud"]["state"] == "pending"
    with app.state.db.begin() as db:
        db.get(BoothSession, sid).finish("completed", NOW)
    assert client.get(f"{URL}/{sid}").json()["outcomes"]["cloud"]["state"] == "unknown"
