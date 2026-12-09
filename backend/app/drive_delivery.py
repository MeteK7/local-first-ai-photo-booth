"""Google Drive adapter and loopback-only account authorization."""

import ctypes
import json
import os
import secrets
import tempfile
from datetime import UTC, datetime
from pathlib import Path
from threading import RLock, Thread
from time import monotonic
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4
from wsgiref.simple_server import WSGIRequestHandler, make_server

from app.delivery import CloudSnapshot, DeliveryFailure
from app.i18n import translate

DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file"
FILE_FIELDS = "id,mimeType,size,trashed,parents,webContentLink,webViewLink"
UPLOAD_CHUNK_BYTES = 1024 * 1024


def protect(content: bytes, *, decrypt=False) -> bytes:
    if os.name != "nt":
        return content

    class Blob(ctypes.Structure):
        _fields_ = [("size", ctypes.c_ulong), ("data", ctypes.POINTER(ctypes.c_ubyte))]

    buffer = ctypes.create_string_buffer(content)
    source = Blob(len(content), ctypes.cast(buffer, ctypes.POINTER(ctypes.c_ubyte)))
    output = Blob()
    operation = ctypes.windll.crypt32.CryptUnprotectData if decrypt else ctypes.windll.crypt32.CryptProtectData
    operation.argtypes = [ctypes.POINTER(Blob), ctypes.c_void_p, ctypes.c_void_p,
                          ctypes.c_void_p, ctypes.c_void_p, ctypes.c_ulong, ctypes.POINTER(Blob)]
    operation.restype = ctypes.c_int
    if not operation(ctypes.byref(source), None, None, None, None, 1, ctypes.byref(output)):
        raise OSError("Credential protection failed")
    try:
        return ctypes.string_at(output.data, output.size)
    finally:
        ctypes.windll.kernel32.LocalFree.argtypes = [ctypes.c_void_p]
        ctypes.windll.kernel32.LocalFree(ctypes.cast(output.data, ctypes.c_void_p))


class TokenVault:
    def __init__(self, settings):
        self.path = settings.data_root / "private" / "drive-token.bin"
        self.lock = RLock()

    def read(self):
        try:
            raw = self.path.read_bytes()
            if raw.startswith(b"DPAPI\0"):
                if os.name != "nt":
                    raise ValueError()
                raw = protect(raw[6:], decrypt=True)
            elif not raw.startswith(b"LOCAL\0") or os.name == "nt":
                raise ValueError()
            else:
                raw = raw[6:]
            value = json.loads(raw)
            if not isinstance(value, dict) or not all(key in value for key in ("account_id", "email", "credentials")):
                raise ValueError()
            return value
        except FileNotFoundError:
            return None
        except (OSError, ValueError, KeyError):
            raise DeliveryFailure("qr.authorization") from None

    def write(self, value):
        raw = json.dumps(value).encode("utf-8")
        raw = b"DPAPI\0" + protect(raw) if os.name == "nt" else b"LOCAL\0" + raw
        self.path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        temporary = None
        try:
            with tempfile.NamedTemporaryFile(dir=self.path.parent, delete=False) as stream:
                temporary = Path(stream.name)
                os.chmod(temporary, 0o600)
                stream.write(raw)
                stream.flush()
                os.fsync(stream.fileno())
            os.replace(temporary, self.path)
        finally:
            if temporary is not None:
                temporary.unlink(missing_ok=True)


class QuietHandler(WSGIRequestHandler):
    def log_message(self, *args):
        pass


def build_service(credentials):
    import httplib2
    from google_auth_httplib2 import AuthorizedHttp
    from googleapiclient.discovery import build
    transport = httplib2.Http(timeout=15)
    # Drive uses HTTP 308 without a Location header to report resumable upload progress.
    transport.redirect_codes = transport.redirect_codes - {308}
    return build("drive", "v3", http=AuthorizedHttp(credentials, http=transport),
                 cache_discovery=False, static_discovery=True)


class DriveConnection:
    def __init__(self, settings, accept_account):
        self.settings, self.accept_account = settings, accept_account
        self.vault = TokenVault(settings)
        self.lock = RLock()
        self.pending = False
        self.authorization_url = None
        self.last_error = None
        self.checked_at = None
        self.thread = None
        self.stopped = False

    @property
    def client_file(self):
        return self.settings.drive_client_file or self.settings.data_root / "private" / "drive-client.json"

    def status(self):
        try:
            with self.vault.lock:
                saved = self.vault.read()
            state = "authorizing" if self.pending else "authorized" if saved else "not-authorized"
            if not self.client_file.is_file() and not saved:
                state = "not-configured"
            if self.last_error and not self.pending:
                state = "error"
            return {"state": state, "account": saved["email"] if saved else None,
                    "error": self.last_error, "checked_at": self.checked_at,
                    "authorization_url": self.authorization_url if self.pending else None}
        except DeliveryFailure as exc:
            return {"state": "error", "account": None, "error": exc.key, "checked_at": self.checked_at,
                    "authorization_url": None}

    def service(self):
        try:
            from google.auth.exceptions import RefreshError
            from google.auth.transport.requests import Request
            from google.oauth2.credentials import Credentials
        except ImportError:
            raise DeliveryFailure("qr.sdkMissing") from None
        with self.vault.lock:
            saved = self.vault.read()
            if not saved:
                raise DeliveryFailure("qr.authorization")
            try:
                credentials = Credentials.from_authorized_user_info(saved["credentials"], scopes=[DRIVE_SCOPE])
                if not credentials.valid:
                    transport = Request()
                    def bounded_request(*args, **kwargs):
                        kwargs["timeout"] = 15
                        return transport(*args, **kwargs)
                    credentials.refresh(bounded_request)
                    saved["credentials"] = json.loads(credentials.to_json())
                    self.vault.write(saved)
                return build_service(credentials)
            except RefreshError:
                self.last_error = "qr.authorization"
                raise DeliveryFailure("qr.authorization") from None
            except (OSError, ValueError, KeyError):
                raise DeliveryFailure("qr.authorization") from None

    @property
    def account_id(self):
        with self.vault.lock:
            saved = self.vault.read()
        if not saved:
            raise DeliveryFailure("qr.authorization")
        return saved["account_id"]

    def check(self):
        try:
            about = GoogleDriveStorage(self)._call(lambda service: service.about().get(fields="user(permissionId,emailAddress)"))
            if about["user"]["permissionId"] != self.account_id:
                raise DeliveryFailure("qr.wrongAccount")
            self.last_error = None
        except DeliveryFailure as exc:
            self.last_error = exc.key
        self.checked_at = datetime.now(UTC)
        return self.status()

    def authorize(self, locale="en"):
        with self.lock:
            if self.pending:
                return self.status()
            try:
                from google_auth_oauthlib.flow import InstalledAppFlow
            except ImportError:
                raise DeliveryFailure("qr.sdkMissing") from None
            try:
                client = json.loads(self.client_file.read_text(encoding="utf-8"))
                installed = client["installed"]
                if (urlsplit(installed["auth_uri"]).hostname != "accounts.google.com"
                        or urlsplit(installed["auth_uri"]).scheme != "https"
                        or installed["token_uri"] != "https://oauth2.googleapis.com/token"):
                    raise ValueError()
            except (OSError, ValueError, KeyError):
                raise DeliveryFailure("qr.clientSetup") from None
            flow = InstalledAppFlow.from_client_config(client, scopes=[DRIVE_SCOPE], autogenerate_code_verifier=True)
            state = secrets.token_urlsafe(32)
            finished = False

            def callback(environ, start_response):
                nonlocal finished
                query = parse_qs(environ.get("QUERY_STRING", ""))
                if (environ.get("PATH_INFO") != "/" or environ.get("REQUEST_METHOD") != "GET"
                        or not secrets.compare_digest(query.get("state", [""])[0], state)):
                    start_response("400 Bad Request", [("Content-Type", "text/plain")])
                    return [b"Invalid authorization response."]
                try:
                    if "code" not in query or "error" in query:
                        raise DeliveryFailure("qr.authorization")
                    flow.fetch_token(code=query["code"][0], timeout=20)
                    credentials = flow.credentials
                    if not credentials.refresh_token or self.stopped:
                        raise DeliveryFailure("qr.authorization")
                    user = build_service(credentials).about().get(fields="user(permissionId,emailAddress)").execute()["user"]
                    if self.stopped:
                        raise DeliveryFailure("qr.authorization")
                    self.accept_account(user["permissionId"])
                    with self.vault.lock:
                        self.vault.write({"account_id": user["permissionId"], "email": user["emailAddress"],
                                          "credentials": json.loads(credentials.to_json())})
                    self.last_error, self.checked_at = None, datetime.now(UTC)
                except DeliveryFailure as exc:
                    self.last_error = exc.key
                except Exception:
                    self.last_error = "qr.authorization"
                finished = True
                start_response("200 OK", [("Content-Type", "text/plain; charset=utf-8"),
                                           ("Cache-Control", "no-store"), ("Referrer-Policy", "no-referrer")])
                return [translate("qr.authReturn", locale).encode("utf-8")]

            server = make_server("127.0.0.1", 0, callback, handler_class=QuietHandler)
            server.timeout = 1
            flow.redirect_uri = f"http://127.0.0.1:{server.server_port}/"
            self.authorization_url, _ = flow.authorization_url(state=state, access_type="offline", prompt="consent")
            self.pending, self.last_error = True, None

            def listen():
                deadline = monotonic() + 180
                try:
                    while not finished and not self.stopped and monotonic() < deadline:
                        server.handle_request()
                    if not finished and not self.stopped:
                        self.last_error = "qr.authTimeout"
                finally:
                    server.server_close()
                    with self.lock:
                        self.pending, self.authorization_url = False, None

            self.thread = Thread(target=listen, name="drive-authorization", daemon=True)
            self.thread.start()
            return self.status()

    def close(self):
        self.stopped = True
        if self.thread:
            self.thread.join(timeout=2)


class DriveNotFound(DeliveryFailure):
    pass


class GoogleDriveStorage:
    name = "google-drive"

    def __init__(self, connection):
        self.connection = connection

    @property
    def account_id(self):
        return self.connection.account_id

    def _call(self, build_request):
        service = None
        try:
            service = self.connection.service()
            return build_request(service).execute(num_retries=0)
        except DeliveryFailure:
            raise
        except Exception as exc:
            status = getattr(getattr(exc, "resp", None), "status", None)
            if status == 404:
                raise DriveNotFound("qr.fileUnavailable") from None
            if status == 401:
                self.connection.last_error = "qr.authorization"
                raise DeliveryFailure("qr.authorization") from None
            if status == 409:
                raise DeliveryFailure("qr.uploadConflict") from None
            if status in (403, 429):
                try:
                    errors = json.loads(exc.content)["error"].get("errors", [])
                    reasons = {item.get("reason") for item in errors}
                except (AttributeError, ValueError, KeyError, TypeError):
                    reasons = set()
                key = "qr.storageFull" if "storageQuotaExceeded" in reasons else "qr.quota" if status == 429 or any(
                    "limit" in str(reason).lower() or "quota" in str(reason).lower() for reason in reasons
                ) else "qr.permissionDenied"
                raise DeliveryFailure(key) from None
            raise DeliveryFailure("qr.unavailable") from None
        finally:
            if service is not None:
                service.close()

    def reserve_id(self):
        return self._call(lambda service: service.files().generateIds(count=1, space="drive", type="files"))["ids"][0]

    def _permissions(self, file_id):
        permissions, page = [], None
        while True:
            result = self._call(lambda service: service.permissions().list(fileId=file_id, pageSize=100,
                pageToken=page, fields="nextPageToken,permissions(id,type,role,allowFileDiscovery,permissionDetails)"))
            permissions.extend(result.get("permissions", []))
            page = result.get("nextPageToken")
            if not page:
                return permissions

    def ensure_folder(self, folder_id):
        try:
            metadata = self._call(lambda service: service.files().get(fileId=folder_id, fields="id,mimeType,trashed"))
        except DriveNotFound:
            try:
                self._call(lambda service: service.files().create(body={"id": folder_id,
                    "name": "PhotoBoothDownloads", "mimeType": "application/vnd.google-apps.folder"}, fields="id"))
            except DeliveryFailure as exc:
                if exc.key != "qr.uploadConflict":
                    raise
            metadata = self._call(lambda service: service.files().get(fileId=folder_id, fields="id,mimeType,trashed"))
        if metadata.get("trashed") or metadata.get("mimeType") != "application/vnd.google-apps.folder":
            raise DeliveryFailure("qr.folderPrivate")
        if any(item["role"] != "owner" for item in self._permissions(folder_id)):
            raise DeliveryFailure("qr.folderPrivate")

    def inspect(self, file_id):
        try:
            metadata = self._call(lambda service: service.files().get(fileId=file_id, fields=FILE_FIELDS))
        except DriveNotFound:
            return CloudSnapshot("missing")
        permissions = self._permissions(file_id)
        public = [item for item in permissions if item["type"] == "anyone"]
        sharing = "restricted"
        if public:
            sharing = "shared" if all(item["role"] == "reader" and not item.get("allowFileDiscovery", False)
                                     for item in public) else "unsafe"
        return CloudSnapshot("in-trash" if metadata.get("trashed") else "exists", sharing,
            metadata.get("webContentLink") or metadata.get("webViewLink"),
            public[0]["id"] if public else None, int(metadata["size"]) if "size" in metadata else None,
            tuple(metadata.get("parents", [])))

    def upload(self, file_id, folder_id, path, *, is_test):
        from googleapiclient.http import MediaFileUpload
        name = ("TEST-" if is_test else "") + uuid4().hex + ".jpg"
        body = {"id": file_id, "name": name, "parents": [folder_id],
                "appProperties": {"photobooth": "qr-delivery", "test": str(is_test).lower()}}
        try:
            self._call(lambda service: service.files().create(body=body,
                media_body=MediaFileUpload(str(path), mimetype="image/jpeg", chunksize=UPLOAD_CHUNK_BYTES, resumable=True),
                fields="id"))
        except DeliveryFailure as exc:
            if exc.key != "qr.uploadConflict":
                raise
        return self.inspect(file_id)

    def share(self, file_id):
        snapshot = self.inspect(file_id)
        if snapshot.state != "exists" or snapshot.sharing == "unsafe":
            raise DeliveryFailure("qr.fileUnavailable")
        if snapshot.sharing != "shared":
            self._call(lambda service: service.permissions().create(fileId=file_id,
                body={"type": "anyone", "role": "reader", "allowFileDiscovery": False}, fields="id"))
        return self.inspect(file_id)

    def restrict(self, file_id):
        for permission in self._permissions(file_id):
            if permission["type"] == "anyone":
                self._call(lambda service: service.permissions().delete(fileId=file_id, permissionId=permission["id"]))
        return self.inspect(file_id)

    def delete(self, file_id):
        try:
            self._call(lambda service: service.files().delete(fileId=file_id))
        except DriveNotFound:
            raise DeliveryFailure("qr.deleteUnconfirmed") from None
