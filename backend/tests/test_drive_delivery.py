import json
import os
from io import BytesIO
from types import SimpleNamespace

import httpx
import pytest

from app.config import Settings
from app.delivery import DeliveryFailure
from app.drive_delivery import DriveConnection, GoogleDriveStorage, TokenVault


def test_resumable_drive_upload_continues_after_308_without_location(monkeypatch):
    import httplib2
    from google.oauth2.credentials import Credentials
    from googleapiclient.http import MediaIoBaseUpload
    from app.drive_delivery import build_service

    calls = []
    chunk_size = 256 * 1024
    content = b"a" * chunk_size + b"last"
    responses = iter([
        ({"status": "200", "location": "http://127.0.0.1/transfer"}, b""),
        ({"status": "308", "range": f"bytes=0-{chunk_size - 1}"}, b""),
        ({"status": "200", "content-type": "application/json"}, b'{"id":"test-file"}'),
    ])

    def respond(_transport, _connection, _uri, method, body, headers):
        calls.append((method, headers.get("content-range")))
        response, data = next(responses)
        return httplib2.Response(response), data

    monkeypatch.setattr(httplib2.Http, "_conn_request", respond)
    with build_service(Credentials(token="test-token")) as service:
        request = service.files().create(body={"name": "test.jpg"}, fields="id",
            media_body=MediaIoBaseUpload(BytesIO(content), mimetype="image/jpeg", chunksize=chunk_size, resumable=True))
        request.uri = "http://127.0.0.1/upload"
        assert request.execute(num_retries=0) == {"id": "test-file"}
    assert calls == [
        ("POST", None),
        ("PUT", f"bytes 0-{chunk_size - 1}/{len(content)}"),
        ("PUT", f"bytes {chunk_size}-{len(content) - 1}/{len(content)}"),
    ]


def test_tokens_are_round_tripped_without_plaintext_on_windows(tmp_path):
    vault = TokenVault(Settings(data_root=tmp_path))
    saved = {"account_id": "test", "email": "booth@example.invalid", "credentials": {"refresh_token": "fake-secret-token"}}
    assert vault.read() is None
    vault.write(saved)
    assert vault.read() == saved
    if os.name == "nt":
        assert b"fake-secret-token" not in vault.path.read_bytes()
        assert vault.path.read_bytes().startswith(b"DPAPI\0")
    vault.path.write_bytes(b"corrupt credentials")
    with pytest.raises(DeliveryFailure, match="qr.authorization"):
        vault.read()


@pytest.mark.parametrize("permissions, expected", [
    ([{"id": "owner", "type": "user", "role": "owner"}], "restricted"),
    ([{"id": "anon", "type": "anyone", "role": "reader", "allowFileDiscovery": False}], "shared"),
    ([{"id": "anon", "type": "anyone", "role": "writer"}], "unsafe"),
    ([{"id": "anon", "type": "anyone", "role": "reader", "allowFileDiscovery": True}], "unsafe"),
])
def test_snapshot_uses_official_download_link_and_effective_anonymous_permissions(monkeypatch, permissions, expected):
    provider = GoogleDriveStorage(SimpleNamespace())
    calls = []
    metadata = {"id": "file", "size": "123", "trashed": True, "parents": ["folder"],
                "webContentLink": "https://drive.google.com/official?resourcekey=preserved"}
    monkeypatch.setattr(provider, "_call", lambda action: (calls.append(action), metadata)[1])
    monkeypatch.setattr(provider, "_permissions", lambda file_id: permissions)
    snapshot = provider.inspect("file")
    assert snapshot.link == metadata["webContentLink"]
    assert snapshot.state == "in-trash" and snapshot.sharing == expected
    assert snapshot.byte_size == 123 and snapshot.parents == ("folder",)


def test_missing_does_not_imply_confirmed_deletion(monkeypatch):
    from app.drive_delivery import DriveNotFound
    provider = GoogleDriveStorage(SimpleNamespace())
    def missing(*args):
        raise DriveNotFound()
    monkeypatch.setattr(provider, "_call", missing)
    assert provider.inspect("missing-file").state == "missing"
    with pytest.raises(DeliveryFailure, match="qr.deleteUnconfirmed"):
        provider.delete("missing-file")


def test_restrict_verifies_permission_removal_instead_of_trusting_a_successful_delete(monkeypatch):
    provider = GoogleDriveStorage(SimpleNamespace())
    monkeypatch.setattr(provider, "_permissions", lambda file_id: [{"id": "inherited", "type": "anyone", "role": "reader"}])
    monkeypatch.setattr(provider, "_call", lambda request: None)
    from app.delivery import CloudSnapshot
    monkeypatch.setattr(provider, "inspect", lambda file_id: CloudSnapshot("exists", "shared"))
    assert provider.restrict("file").sharing == "shared"


def test_desktop_authorization_is_loopback_state_checked_and_saves_only_after_account_check(tmp_path, monkeypatch):
    from app import drive_delivery
    from google_auth_oauthlib.flow import InstalledAppFlow
    accepted, requests = [], []
    connection = DriveConnection(Settings(data_root=tmp_path, drive_client_file=tmp_path / "private" / "client.json"), accepted.append)
    connection.client_file.parent.mkdir(parents=True)
    connection.client_file.write_text(json.dumps({"installed": {"client_id": "fake", "client_secret": "fake",
        "auth_uri": "https://accounts.google.com/o/oauth2/auth", "token_uri": "https://oauth2.googleapis.com/token"}}))

    class Flow:
        credentials = SimpleNamespace(refresh_token="fake-token", to_json=lambda: '{"refresh_token":"fake-token"}')
        def authorization_url(self, **kwargs):
            self.state = kwargs["state"]
            return "https://accounts.google.com/test", self.state
        def fetch_token(self, **kwargs):
            requests.append(kwargs)

    flow = Flow()
    monkeypatch.setattr(InstalledAppFlow, "from_client_config", lambda *args, **kwargs: flow)
    about = SimpleNamespace(get=lambda **kwargs: SimpleNamespace(execute=lambda: {"user": {
        "permissionId": "booth-id", "emailAddress": "booth@example.invalid"}}))
    monkeypatch.setattr(drive_delivery, "build_service", lambda credentials: SimpleNamespace(about=lambda: about))
    try:
        status = connection.authorize()
        assert status["state"] == "authorizing"
        assert flow.redirect_uri.startswith("http://127.0.0.1:")
        bad = httpx.get(flow.redirect_uri, params={"state": "wrong", "code": "fake-code"})
        assert bad.status_code == 400 and not requests
        good = httpx.get(flow.redirect_uri, params={"state": flow.state, "code": "fake-code"})
        assert good.status_code == 200
        assert accepted == ["booth-id"]
        assert connection.vault.read()["account_id"] == "booth-id"
        assert requests == [{"code": "fake-code", "timeout": 20}]
    finally:
        connection.close()
