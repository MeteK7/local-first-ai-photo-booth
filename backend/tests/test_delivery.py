"""Exercise Drive delivery with an in-memory remote provider, never a Google account."""

from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from io import BytesIO
from threading import Event
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import select

from app.delivery import CloudPhoto, CloudSnapshot, DeliveryFailure, QRSettings
from app.main import create_app
from app.media import asset_path, save_original
from app.photos import OriginalPhoto
from app.sessions import BoothSession, State
from test_foundation import BASE, HEADERS, settings

PHONES = "/api/sessions/current/photos/phone-links"
ADMIN = "/api/admin/qr"
pytestmark = pytest.mark.postgres


class FakeStorage:
    name = "google-drive"

    def __init__(self):
        self.account_id = "test-account-" + uuid4().hex
        self.files, self.uploads, self.deleted = {}, [], []
        self.fail_upload_response = self.fail_sharing = self.fail_deleting = False
        self.after_upload = lambda: None
        self.folder = None

    def reserve_id(self):
        return uuid4().hex

    def ensure_folder(self, folder_id):
        self.folder = folder_id

    def inspect(self, file_id):
        return self.files.get(file_id, CloudSnapshot("missing"))

    def upload(self, file_id, folder_id, path, *, is_test):
        assert file_id not in self.files, "A retry must reconcile the reserved file ID"
        self.uploads.append((file_id, path.read_bytes(), is_test))
        self.files[file_id] = CloudSnapshot("exists", "restricted", "https://drive.google.com/test/" + file_id,
                                          byte_size=path.stat().st_size, parents=(folder_id,))
        self.after_upload()
        if self.fail_upload_response:
            self.fail_upload_response = False
            raise DeliveryFailure()
        return self.files[file_id]

    def share(self, file_id):
        if self.fail_sharing:
            raise DeliveryFailure("qr.permissionDenied")
        self.files[file_id] = replace(self.files[file_id], sharing="shared", permission_id="anonymous")
        return self.files[file_id]

    def restrict(self, file_id):
        self.files[file_id] = replace(self.files[file_id], sharing="restricted", permission_id=None)
        return self.files[file_id]

    def delete(self, file_id):
        if self.fail_deleting:
            raise DeliveryFailure()
        if file_id not in self.files:
            raise DeliveryFailure("qr.deleteUnconfirmed")
        del self.files[file_id]
        self.deleted.append(file_id)


@pytest.fixture
def booth(settings, monkeypatch):
    from app import main
    from app.admin import AdminUser
    from app.security import hash_password
    from contextlib import asynccontextmanager

    @asynccontextmanager
    async def idle(*args):
        yield

    monkeypatch.setattr(main, "print_worker", idle)
    monkeypatch.setattr(main, "ai_worker", idle)
    monkeypatch.setattr(main, "creative_worker", idle)
    app = create_app(settings)
    storage = FakeStorage()
    app.state.qr_delivery.storage = storage
    # These tests use only the explicitly guarded photobooth_test database.
    with app.state.db.begin() as db:
        for session in db.scalars(select(BoothSession).where(BoothSession.state == State.ACTIVE)):
            session.finish(State.CANCELED, datetime.now(UTC))
        config = db.get(QRSettings, 1)
        config.mode, config.account_id, config.folder_id = "google-drive", storage.account_id, None
        username = "drive-test-" + uuid4().hex
        db.add(AdminUser(username=username, password_hash=hash_password("delivery-test-password")))
    with TestClient(app, base_url=BASE) as client:
        client.post("/api/admin/login", json={"username": username, "password": "delivery-test-password"}, headers=HEADERS).raise_for_status()
        yield app, client, storage
    with app.state.db.begin() as db:
        config = db.get(QRSettings, 1)
        config.mode, config.account_id, config.folder_id = "local", None, None
    app.state.db.kw["bind"].dispose()


def photo(app, client, *, is_test=None):
    session_id = UUID(client.post("/api/sessions", headers=HEADERS).raise_for_status().json()["id"])
    photo_id = uuid4()
    with BytesIO() as stream, Image.new("RGB", (40, 60), "navy") as image:
        image.save(stream, "JPEG")
        content = stream.getvalue()
    save_original(app.state.settings.data_root, photo_id, content)
    with app.state.db.begin() as db:
        if is_test is not None:
            db.get(BoothSession, session_id).is_test = is_test
        db.add(OriginalPhoto(id=photo_id, session_id=session_id, request_id=uuid4(), captured_at=datetime.now(UTC),
                             byte_size=len(content), width=40, height=60))
    return {"asset_id": str(photo_id), "kind": "original", "drive_consent": True}, session_id, content


def records(app, session_id):
    with app.state.db() as db:
        return list(db.scalars(select(CloudPhoto).where(CloudPhoto.session_id == session_id)))


def test_selected_result_only_consent_owner_and_duplicate_reuse(booth):
    app, client, storage = booth
    body, session_id, content = photo(app, client)
    assert client.get("/api/sessions/current").json()["qr_provider"] == "google-drive"
    assert app.state.download_base is None
    no_consent = client.post(PHONES, json={**body, "drive_consent": False}, headers=HEADERS)
    assert no_consent.status_code == 422 and not storage.uploads
    with TestClient(app, base_url=BASE) as other:
        other.post("/api/sessions", headers=HEADERS).raise_for_status()
        assert other.post(PHONES, json=body, headers=HEADERS).status_code == 404
    first = client.post(PHONES, json=body, headers=HEADERS).raise_for_status().json()
    assert first["provider"] == "google-drive" and first["expires_at"] is None
    assert first["url"].startswith("https://drive.google.com/")
    assert client.post(PHONES, json=body, headers=HEADERS).json() == first
    assert len(storage.uploads) == 1 and storage.uploads[0][1] == content
    assert len(records(app, session_id)) == 1
    row = records(app, session_id)[0]
    assert row.upload_status == "ready" and row.sharing_status == "shared"
    assert not row.is_test and storage.uploads[0][2] is False


def test_upload_response_lost_and_sharing_failure_are_reconciled_without_duplicates(booth):
    app, client, storage = booth
    body, session_id, _ = photo(app, client)
    storage.fail_upload_response = True
    assert client.post(PHONES, json=body, headers=HEADERS).status_code == 503
    assert records(app, session_id)[0].uploaded_at is None
    storage.fail_sharing = True
    assert client.post(PHONES, json=body, headers=HEADERS).status_code == 503
    assert records(app, session_id)[0].uploaded_at is not None
    storage.fail_sharing = False
    assert client.post(PHONES, json=body, headers=HEADERS).status_code == 201
    assert len(storage.uploads) == 1


def test_restriction_and_external_restriction_are_not_undone_by_customer(booth):
    app, client, storage = booth
    body, session_id, content = photo(app, client)
    client.post(PHONES, json=body, headers=HEADERS).raise_for_status()
    row = records(app, session_id)[0]
    restricted = client.post(f"{ADMIN}/photos/{row.id}/action", json={"action": "restrict"}, headers=HEADERS)
    assert restricted.status_code == 200 and restricted.json()["sharing_status"] == "restricted"
    assert client.post(PHONES, json=body, headers=HEADERS).status_code == 409
    assert storage.inspect(row.file_id).sharing == "restricted" and len(storage.uploads) == 1
    assert asset_path(app.state.settings.data_root, "originals", UUID(body["asset_id"])).read_bytes() == content


@pytest.mark.parametrize("change", ["restricted", "in-trash", "missing", "unsafe"])
def test_external_drive_changes_are_observed_and_never_repaired_silently(booth, change):
    app, client, storage = booth
    body, session_id, _ = photo(app, client)
    client.post(PHONES, json=body, headers=HEADERS).raise_for_status()
    row = records(app, session_id)[0]
    snapshot = storage.files[row.file_id]
    storage.files[row.file_id] = (replace(snapshot, sharing=change) if change in ("restricted", "unsafe")
                                  else replace(snapshot, state=change))
    assert client.post(PHONES, json=body, headers=HEADERS).status_code == 409
    assert len(storage.uploads) == 1
    assert storage.files[row.file_id].state == (change if change in ("in-trash", "missing") else "exists")


def test_mode_switch_guard_authentication_and_manual_maintenance(booth):
    app, client, storage = booth
    with TestClient(app, base_url=BASE) as other:
        assert other.get(ADMIN + "/settings").status_code == 401
        assert other.get(ADMIN + "/photos").status_code == 401
        assert other.post(ADMIN + "/authorize", json={}, headers=HEADERS).status_code == 401
        assert other.post(ADMIN + "/batches/preview", json={"action": "delete"}, headers=HEADERS).status_code == 401
    body, session_id, _ = photo(app, client)
    client.post(PHONES, json=body, headers=HEADERS).raise_for_status()
    assert client.put(ADMIN + "/settings", json={"mode": "local"}, headers=HEADERS).status_code == 409
    row = records(app, session_id)[0]
    with TestClient(app, base_url=BASE) as other:
        assert other.get(f"{ADMIN}/photos/{row.id}/thumbnail").status_code == 401
        assert other.post(f"{ADMIN}/photos/{row.id}/action", json={"action": "delete"}, headers=HEADERS).status_code == 401
    client.post("/api/sessions/current/finish", json={"state": "completed"}, headers=HEADERS).raise_for_status()
    assert storage.inspect(row.file_id).sharing == "shared"
    with app.state.db.begin() as db:
        db.get(CloudPhoto, row.id).uploaded_at = datetime.now(UTC) - timedelta(days=30001)
    assert client.get(ADMIN + "/photos?page_size=1").json()["page_size"] == 1
    preview = client.post(ADMIN + "/batches/preview", json={"action": "delete", "older_than_days": 30000}, headers=HEADERS).json()
    assert preview["count"] == 1
    assert row.file_id not in storage.deleted
    assert client.post(f"{ADMIN}/batches/{preview['id']}/execute", json={}, headers=HEADERS).status_code == 422
    completed = client.post(f"{ADMIN}/batches/{preview['id']}/execute", json={"confirmed": True}, headers=HEADERS).json()
    assert completed["done"] and completed["succeeded"] == 1
    assert records(app, session_id)[0].deleted_at is not None
    assert client.put(ADMIN + "/settings", json={"mode": "local"}, headers=HEADERS).status_code == 200


def test_cancel_offline_is_durable_and_deletes_only_canceled_session_uploads(booth):
    app, client, storage = booth
    body, session_id, content = photo(app, client)
    client.post(PHONES, json=body, headers=HEADERS).raise_for_status()
    row = records(app, session_id)[0]
    storage.fail_deleting = True
    canceled = client.post("/api/sessions/current/finish", json={"state": "canceled"}, headers=HEADERS).raise_for_status().json()
    assert canceled["cloud_deletion_pending"]
    app.state.qr_delivery.retry_cancellations()
    assert records(app, session_id)[0].deleted_at is None
    assert records(app, session_id)[0].desired_access == "deleted"
    assert storage.inspect(row.file_id).sharing == "shared"
    storage.fail_deleting = False
    app.state.qr_delivery.retry_cancellations()
    assert records(app, session_id)[0].deleted_at is not None
    assert row.file_id in storage.deleted
    assert asset_path(app.state.settings.data_root, "originals", UUID(body["asset_id"])).read_bytes() == content


def test_cancel_racing_upload_never_displays_a_qr_or_leaves_an_untracked_file(booth):
    app, client, storage = booth
    body, session_id, _ = photo(app, client)
    uploaded, release = Event(), Event()
    storage.after_upload = lambda: (uploaded.set(), release.wait(10))
    with ThreadPoolExecutor(max_workers=2) as pool:
        pending = pool.submit(client.post, PHONES, json=body, headers=HEADERS)
        assert uploaded.wait(5)
        canceled = client.post("/api/sessions/current/finish", json={"state": "canceled"}, headers=HEADERS)
        assert canceled.status_code == 200
        release.set()
        assert pending.result(timeout=10).status_code == 409
    app.state.qr_delivery.retry_cancellations()
    assert len(storage.uploads) == 1
    assert records(app, session_id)[0].deleted_at is not None


def test_developer_uploads_need_explicit_permission_and_are_marked_test(booth):
    app, client, storage = booth
    body, _, _ = photo(app, client, is_test=True)
    assert client.post(PHONES, json=body, headers=HEADERS).status_code == 409
    assert not storage.uploads
    client.post("/api/sessions/current/finish", json={"state": "completed"}, headers=HEADERS).raise_for_status()
    client.put("/api/admin/developer", json={"enabled": True}, headers=HEADERS).raise_for_status()
    assert client.put(ADMIN + "/settings", json={"mode": "google-drive", "allow_test_uploads": True}, headers=HEADERS).status_code == 200
    body, session_id, _ = photo(app, client)
    client.post(PHONES, json=body, headers=HEADERS).raise_for_status()
    assert storage.uploads[0][2] and records(app, session_id)[0].is_test


def test_refresh_uses_file_id_even_after_move_and_reports_failed_delete_honestly(booth):
    app, client, storage = booth
    body, session_id, _ = photo(app, client)
    client.post(PHONES, json=body, headers=HEADERS).raise_for_status()
    row = records(app, session_id)[0]
    storage.files[row.file_id] = replace(storage.files[row.file_id], parents=("another-folder",))
    refreshed = client.post(f"{ADMIN}/photos/{row.id}/action", json={"action": "refresh"}, headers=HEADERS).json()
    assert refreshed["outside_folder"] and refreshed["sharing_status"] == "shared"
    storage.fail_deleting = True
    assert client.post(f"{ADMIN}/photos/{row.id}/action", json={"action": "delete"}, headers=HEADERS).status_code == 503
    assert records(app, session_id)[0].deleted_at is None
    assert client.post(PHONES, json=body, headers=HEADERS).status_code == 409


def test_concurrent_qr_requests_do_not_create_two_uploads(booth):
    app, client, storage = booth
    body, session_id, _ = photo(app, client)
    uploaded, release = Event(), Event()
    storage.after_upload = lambda: (uploaded.set(), release.wait(10))
    with ThreadPoolExecutor(max_workers=2) as pool:
        first = pool.submit(client.post, PHONES, json=body, headers=HEADERS)
        assert uploaded.wait(5)
        assert client.post(PHONES, json=body, headers=HEADERS).status_code == 409
        release.set()
        assert first.result(timeout=10).status_code == 201
    assert len(storage.uploads) == 1 and len(records(app, session_id)) == 1


def test_identical_photos_in_separate_sessions_have_independent_cancellation(booth):
    app, client, storage = booth
    first, first_session, first_bytes = photo(app, client)
    client.post(PHONES, json=first, headers=HEADERS).raise_for_status()
    first_file = records(app, first_session)[0].file_id
    client.post("/api/sessions/current/finish", json={"state": "completed"}, headers=HEADERS).raise_for_status()
    second, second_session, second_bytes = photo(app, client)
    assert first_bytes == second_bytes
    client.post(PHONES, json=second, headers=HEADERS).raise_for_status()
    assert len(storage.uploads) == 2
    storage.fail_deleting = True
    client.post("/api/sessions/current/finish", json={"state": "canceled"}, headers=HEADERS).raise_for_status()
    storage.fail_deleting = False
    from app.delivery import DeliveryService
    restarted = DeliveryService(app.state.settings, app.state.db, app.state.developer, storage)
    restarted.retry_cancellations()
    assert records(app, second_session)[0].deleted_at is not None
    assert storage.inspect(first_file).sharing == "shared"
    assert records(app, first_session)[0].deleted_at is None


def test_switching_to_drive_closes_the_lan_listener_and_audits_the_change(booth, monkeypatch):
    from contextlib import asynccontextmanager
    from app import downloads
    from app.delivery import QRAudit
    app, client, storage = booth
    events = []

    @asynccontextmanager
    async def listener(*args):
        events.append("started")
        try:
            yield "http://192.168.42.7:8001"
        finally:
            events.append("stopped")

    monkeypatch.setattr(downloads, "delivery_listener", listener)
    assert client.put(ADMIN + "/settings", json={"mode": "local"}, headers=HEADERS).status_code == 200
    assert app.state.download_base == "http://192.168.42.7:8001"
    assert client.put(ADMIN + "/settings", json={"mode": "google-drive"}, headers=HEADERS).status_code == 200
    assert app.state.download_base is None and events == ["started", "stopped"]
    with app.state.db() as db:
        assert db.scalar(select(QRAudit).where(QRAudit.action == "mode", QRAudit.value == "local -> google-drive")) is not None
