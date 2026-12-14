"""Provider-neutral QR delivery records and cloud operation coordination."""

import asyncio
import logging
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from hashlib import file_digest
from pathlib import Path
from threading import Event, Lock
from typing import Protocol
from uuid import UUID, uuid4

from sqlalchemy import BigInteger, CheckConstraint, DateTime, ForeignKey, String, Text, UniqueConstraint, func, select
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base
from app.i18n import LocalizedError
from app.sessions import BoothSession, State

log = logging.getLogger("uvicorn.error")


class QRSettings(Base):
    __tablename__ = "qr_settings"
    __table_args__ = (CheckConstraint("id = 1", name="qr_settings_singleton"),
                     CheckConstraint("mode IN ('local', 'google-drive')", name="qr_settings_mode"))
    id: Mapped[int] = mapped_column(primary_key=True, default=1)
    mode: Mapped[str] = mapped_column(String(24), server_default="local")
    account_id: Mapped[str | None] = mapped_column(String(256))
    folder_id: Mapped[str | None] = mapped_column(String(256))
    changed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class CloudPhoto(Base):
    __tablename__ = "cloud_photos"
    __table_args__ = (
        UniqueConstraint("provider", "account_id", "session_id", "kind", "asset_id", "content_hash",
                         name="cloud_photo_result"),
        UniqueConstraint("provider", "account_id", "file_id", name="cloud_photo_remote_file"),
        CheckConstraint("kind IN ('original', 'filmstrip', 'effect', 'creative')", name="cloud_photo_kind"),
        CheckConstraint("desired_access IN ('shared', 'restricted', 'deleted')", name="cloud_photo_access"),
    )
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    session_id: Mapped[UUID] = mapped_column(ForeignKey("booth_sessions.id"), index=True)
    kind: Mapped[str] = mapped_column(String(16))
    asset_id: Mapped[UUID]
    content_hash: Mapped[str] = mapped_column(String(64))
    provider: Mapped[str] = mapped_column(String(24))
    account_id: Mapped[str] = mapped_column(String(256))
    file_id: Mapped[str] = mapped_column(String(256))
    folder_id: Mapped[str] = mapped_column(String(256))
    link: Mapped[str | None] = mapped_column(Text)
    permission_id: Mapped[str | None] = mapped_column(String(256))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    uploaded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), index=True)
    byte_size: Mapped[int] = mapped_column(BigInteger)
    upload_status: Mapped[str] = mapped_column(String(24), default="reserved")
    cloud_state: Mapped[str] = mapped_column(String(24), default="unknown")
    sharing_status: Mapped[str] = mapped_column(String(24), default="unknown")
    desired_access: Mapped[str] = mapped_column(String(16), default="shared")
    last_sync_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    restricted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    outside_folder: Mapped[bool] = mapped_column(default=False)
    is_test: Mapped[bool] = mapped_column(default=False)
    last_error: Mapped[str | None] = mapped_column(String(80))


class QRAudit(Base):
    __tablename__ = "qr_audit"
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    user_id: Mapped[UUID] = mapped_column(ForeignKey("admin_users.id"))
    action: Mapped[str] = mapped_column(String(32))
    value: Mapped[str] = mapped_column(String(256))


class QRBatch(Base):
    __tablename__ = "qr_batches"
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("admin_users.id"))
    action: Mapped[str] = mapped_column(String(16))
    ids: Mapped[list] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cursor: Mapped[int] = mapped_column(default=0)
    succeeded: Mapped[int] = mapped_column(default=0)
    failed: Mapped[int] = mapped_column(default=0)


class DeliveryFailure(Exception):
    def __init__(self, key="qr.unavailable"):
        self.key = key
        super().__init__(key)


@dataclass(frozen=True)
class CloudSnapshot:
    state: str
    sharing: str = "unknown"
    link: str | None = None
    permission_id: str | None = None
    byte_size: int | None = None
    parents: tuple[str, ...] = ()


class StorageProvider(Protocol):
    name: str
    @property
    def account_id(self) -> str: ...
    def reserve_id(self) -> str: ...
    def ensure_folder(self, folder_id: str) -> None: ...
    def inspect(self, file_id: str) -> CloudSnapshot: ...
    def upload(self, file_id: str, folder_id: str, path: Path, *, is_test: bool) -> CloudSnapshot: ...
    def share(self, file_id: str) -> CloudSnapshot: ...
    def restrict(self, file_id: str) -> CloudSnapshot: ...
    def delete(self, file_id: str) -> None: ...


class QRProvider(Protocol):
    def prepare(self, request, token, kind, asset_id): ...


class CloudDelivery:
    def __init__(self, service):
        self.service = service

    def prepare(self, request, token, kind, asset_id):
        from app.downloads import PhoneLink, qr_image
        from app.photos import require_session, stored_file
        from app.results import RESULT_AREAS, require_owned_result
        with self.service.sessions() as db:
            session = require_session(db, token)
            require_owned_result(db, session.id, asset_id, kind)
            path = stored_file(request, RESULT_AREAS[kind], asset_id, db=db)
            session_id = session.id
            if session.is_test and not self.service.allow_test_uploads:
                raise LocalizedError(409, "qr.testDisabled")
        link = self.service.prepare_cloud(session_id, kind, asset_id, path)
        from app.session_operations import remember_final_image
        with self.service.sessions.begin() as db:
            remember_final_image(db, session_id, kind, asset_id)
        return PhoneLink(url=link, qr_image=qr_image(link), expires_at=None, provider=self.service.storage.name)


class DeliveryService:
    def __init__(self, settings, sessions, developer, storage: StorageProvider):
        self.settings, self.sessions, self.developer, self.storage = settings, sessions, developer, storage
        self.providers: dict[str, QRProvider] = {}
        self.wake = Event()
        self._locks: dict[str, Lock] = {}
        self._locks_guard = Lock()
        self._listener = None
        self._loop = None
        self._app = None

    @property
    def allow_test_uploads(self):
        return self.developer.enabled and self.developer.drive_uploads

    @allow_test_uploads.setter
    def allow_test_uploads(self, value):
        self.developer.drive_uploads = value

    def lock(self, key) -> Lock:
        with self._locks_guard:
            return self._locks.setdefault(str(key), Lock())

    def mode(self, db=None):
        if db is not None:
            return db.get(QRSettings, 1).mode
        with self.sessions() as db:
            return self.mode(db)

    def active(self, db):
        return db.scalar(select(BoothSession.id).where(BoothSession.state == State.ACTIVE,
                         BoothSession.expires_at > datetime.now(UTC)).limit(1)) is not None

    def accept_account(self, account_id):
        with self.developer.lock, self.sessions.begin() as db:
            if self.active(db):
                raise DeliveryFailure("qr.activeSession")
            config = db.get(QRSettings, 1, with_for_update=True)
            if config.account_id and config.account_id != account_id:
                raise DeliveryFailure("qr.wrongAccount")
            config.account_id = account_id

    async def _switch_listener(self, mode):
        from app.downloads import delivery_listener
        if self._listener is not None:
            await self._listener.__aexit__(None, None, None)
            self._listener = None
        self._app.state.download_base = None
        if mode == "local":
            self._listener = delivery_listener(self.settings, self.sessions)
            self._app.state.download_base = await self._listener.__aenter__()

    def select_mode(self, mode, user_id, *, allow_test_uploads=None):
        with self.developer.lock:
            old, switched = None, False
            try:
                with self.sessions.begin() as db:
                    if self.active(db):
                        raise LocalizedError(409, "qr.activeSession")
                    config = db.get(QRSettings, 1, with_for_update=True)
                    old = config.mode
                    if allow_test_uploads and not self.developer.enabled:
                        raise LocalizedError(409, "qr.testModeRequired")
                    if old != mode:
                        if self._loop:
                            switched = True
                            asyncio.run_coroutine_threadsafe(self._switch_listener(mode), self._loop).result(timeout=10)
                        config.mode, config.changed_at = mode, datetime.now(UTC)
                        db.add(QRAudit(at=config.changed_at, user_id=user_id, action="mode", value=f"{old} -> {mode}"))
                    if allow_test_uploads is not None:
                        db.add(QRAudit(at=datetime.now(UTC), user_id=user_id, action="test_uploads",
                                       value=str(allow_test_uploads).lower()))
                if allow_test_uploads is not None:
                    self.allow_test_uploads = allow_test_uploads
            except Exception:
                if switched:
                    try:
                        asyncio.run_coroutine_threadsafe(self._switch_listener(old), self._loop).result(timeout=10)
                    except Exception as exc:
                        log.warning("QR listener rollback failed (%s).", type(exc).__name__)
                raise

    def _remember(self, photo_id, snapshot, *, uploaded=False):
        with self.sessions.begin() as db:
            row = db.get(CloudPhoto, photo_id, with_for_update=True)
            if row.deleted_at:
                return
            row.cloud_state, row.sharing_status = snapshot.state, snapshot.sharing
            row.last_sync_at, row.last_error = datetime.now(UTC), None
            if snapshot.link:
                row.link = snapshot.link
            row.permission_id = snapshot.permission_id
            if snapshot.byte_size is not None:
                row.byte_size = snapshot.byte_size
            if snapshot.state in ("exists", "in-trash"):
                row.outside_folder = row.folder_id not in snapshot.parents
            if uploaded and row.uploaded_at is None:
                row.uploaded_at = datetime.now(UTC)
                row.upload_status = "uploaded"
            if (row.desired_access == "shared" and row.upload_status == "ready"
                    and (snapshot.state != "exists" or snapshot.sharing != "shared")):
                row.desired_access = "restricted"

    def _failed(self, photo_id, error, *, known=False):
        with self.sessions.begin() as db:
            row = db.get(CloudPhoto, photo_id, with_for_update=True)
            row.last_error, row.last_sync_at = error.key, datetime.now(UTC)
            if not known:
                row.cloud_state, row.sharing_status = "unknown", "unknown"

    def _can_share(self, photo_id):
        with self.sessions() as db:
            row = db.get(CloudPhoto, photo_id)
            owner = db.get(BoothSession, row.session_id)
            if owner.state == State.CANCELED or row.desired_access != "shared":
                raise DeliveryFailure("qr.restricted")
            return row

    def prepare_cloud(self, session_id, kind, asset_id, path):
        key = f"prepare:{session_id}:{kind}:{asset_id}"
        lock = self.lock(key)
        if not lock.acquire(blocking=False):
            raise LocalizedError(409, "qr.busy")
        photo_id = None
        try:
            account = self.storage.account_id
            with path.open("rb") as stream:
                digest = file_digest(stream, "sha256").hexdigest()
            with self.lock("folder"):
                with self.sessions() as db:
                    config = db.get(QRSettings, 1)
                    if config.account_id != account:
                        raise DeliveryFailure("qr.wrongAccount")
                    folder_id = config.folder_id
                if not folder_id:
                    folder_id = self.storage.reserve_id()
                    with self.sessions.begin() as db:
                        db.get(QRSettings, 1).folder_id = folder_id
                self.storage.ensure_folder(folder_id)
            with self.sessions() as db:
                row = db.scalar(select(CloudPhoto).where(CloudPhoto.session_id == session_id,
                    CloudPhoto.kind == kind, CloudPhoto.asset_id == asset_id, CloudPhoto.content_hash == digest,
                    CloudPhoto.provider == self.storage.name, CloudPhoto.account_id == account))
            if row is None:
                file_id = self.storage.reserve_id()
                with self.sessions.begin() as db:
                    owner = db.get(BoothSession, session_id, with_for_update=True)
                    if owner.state != State.ACTIVE:
                        raise DeliveryFailure("qr.restricted")
                    row = CloudPhoto(session_id=session_id, kind=kind, asset_id=asset_id, content_hash=digest,
                        provider=self.storage.name, account_id=account, file_id=file_id, folder_id=folder_id,
                        created_at=datetime.now(UTC), byte_size=path.stat().st_size, is_test=owner.is_test)
                    db.add(row)
                    db.flush()
            photo_id = row.id
            with self.lock(photo_id):
                row = self._can_share(photo_id)
                snapshot = self.storage.inspect(row.file_id)
                if snapshot.state == "missing" and row.uploaded_at is None:
                    self._can_share(photo_id)
                    snapshot = self.storage.upload(row.file_id, row.folder_id, path, is_test=row.is_test)
                self._remember(photo_id, snapshot, uploaded=snapshot.state == "exists")
                row = self._can_share(photo_id)
                if snapshot.state != "exists":
                    raise DeliveryFailure("qr.fileUnavailable")
                if row.upload_status == "ready" and snapshot.sharing != "shared":
                    raise DeliveryFailure("qr.restricted")
                if snapshot.sharing == "restricted":
                    self._can_share(photo_id)
                    snapshot = self.storage.share(row.file_id)
                    self._remember(photo_id, snapshot)
                row = self._can_share(photo_id)
                if snapshot.sharing != "shared" or not snapshot.link:
                    raise DeliveryFailure("qr.fileUnavailable")
                with self.sessions.begin() as db:
                    owner = db.get(BoothSession, session_id, with_for_update=True)
                    row = db.get(CloudPhoto, photo_id, with_for_update=True)
                    if owner.state == State.CANCELED or row.desired_access != "shared":
                        self.wake.set()
                        raise DeliveryFailure("qr.restricted")
                    row.upload_status = "ready"
                return snapshot.link
        except DeliveryFailure as exc:
            if photo_id is not None:
                self._failed(photo_id, exc, known=exc.key in ("qr.restricted", "qr.fileUnavailable"))
            raise LocalizedError(503 if exc.key not in ("qr.restricted", "qr.fileUnavailable") else 409, exc.key) from None
        except OSError:
            raise LocalizedError(503, "qr.localMissing") from None
        finally:
            lock.release()

    def queue_cancellation(self, db, session_id):
        rows = list(db.scalars(select(CloudPhoto).where(CloudPhoto.session_id == session_id,
                         CloudPhoto.deleted_at.is_(None)).with_for_update()))
        for row in rows:
            row.desired_access = "deleted"
        return bool(rows)

    def manage(self, photo_id, action):
        with self.lock(photo_id):
            with self.sessions.begin() as db:
                row = db.get(CloudPhoto, photo_id, with_for_update=True)
                if row is None:
                    raise LocalizedError(404, "qr.fileUnavailable")
                if row.deleted_at:
                    return
                if action != "refresh":
                    owner = db.get(BoothSession, row.session_id)
                    row.desired_access = "deleted" if action == "delete" or owner.state == State.CANCELED else "restricted"
            snapshot = None
            try:
                if row.account_id != self.storage.account_id:
                    raise DeliveryFailure("qr.wrongAccount")
                if action == "delete":
                    self.storage.delete(row.file_id)
                    with self.sessions.begin() as db:
                        item = db.get(CloudPhoto, photo_id, with_for_update=True)
                        item.deleted_at = item.last_sync_at = datetime.now(UTC)
                        item.cloud_state, item.sharing_status, item.last_error = "deleted", "restricted", None
                        item.link = None
                else:
                    snapshot = self.storage.restrict(row.file_id) if action == "restrict" else self.storage.inspect(row.file_id)
                    self._remember(photo_id, snapshot)
                    if action == "restrict":
                        if snapshot.state not in ("exists", "in-trash") or snapshot.sharing != "restricted":
                            raise DeliveryFailure("qr.restrictUnconfirmed")
                        with self.sessions.begin() as db:
                            db.get(CloudPhoto, photo_id).restricted_at = datetime.now(UTC)
            except DeliveryFailure as exc:
                self._failed(photo_id, exc, known=snapshot is not None)
                raise LocalizedError(503, exc.key) from None

    def retry_cancellations(self, should_stop=None):
        try:
            account = self.storage.account_id
        except DeliveryFailure:
            return
        with self.sessions.begin() as db:
            rows = list(db.scalars(select(CloudPhoto).join(BoothSession).where(
                BoothSession.state == State.CANCELED, CloudPhoto.deleted_at.is_(None),
                CloudPhoto.account_id == account, CloudPhoto.provider == self.storage.name)
                .order_by(CloudPhoto.last_sync_at.nulls_first(), CloudPhoto.created_at).limit(10)))
            for row in rows:
                row.desired_access = "deleted"
            ids = [row.id for row in rows]
        for photo_id in ids:
            if should_stop is not None and should_stop():
                break
            try:
                self.manage(photo_id, "delete")
            except LocalizedError:
                pass

    def batch_preview(self, action, days, user_id):
        with self.sessions.begin() as db:
            query = select(CloudPhoto.id).where(CloudPhoto.deleted_at.is_(None))
            if action != "refresh":
                query = query.where(func.coalesce(CloudPhoto.uploaded_at, CloudPhoto.created_at)
                                    < datetime.now(UTC) - timedelta(days=days))
            if action == "restrict":
                query = query.where(CloudPhoto.sharing_status != "restricted")
            ids = [str(value) for value in db.scalars(query.order_by(CloudPhoto.created_at, CloudPhoto.id))]
            row = QRBatch(user_id=user_id, action=action, ids=ids, created_at=datetime.now(UTC))
            db.add(row)
            db.flush()
            return self.batch_view(row)

    @staticmethod
    def batch_view(row):
        return {"id": row.id, "action": row.action, "count": len(row.ids), "processed": row.cursor,
                "succeeded": row.succeeded, "failed": row.failed, "done": row.cursor == len(row.ids)}

    def batch_step(self, batch_id, user_id):
        with self.lock(f"batch:{batch_id}"):
            with self.sessions.begin() as db:
                row = db.get(QRBatch, batch_id, with_for_update=True)
                if row is None or row.user_id != user_id:
                    raise LocalizedError(404, "qr.batchUnavailable")
                if row.confirmed_at is None:
                    if row.created_at < datetime.now(UTC) - timedelta(minutes=15):
                        raise LocalizedError(409, "qr.batchUnavailable")
                    row.confirmed_at = datetime.now(UTC)
                    db.add(QRAudit(at=row.confirmed_at, user_id=user_id, action=f"bulk_{row.action}", value=str(len(row.ids))))
                ids, action = row.ids[row.cursor:row.cursor + 1], row.action
            for value in ids:
                success = True
                try:
                    self.manage(UUID(value), action)
                except LocalizedError:
                    success = False
                with self.sessions.begin() as db:
                    row = db.get(QRBatch, batch_id, with_for_update=True)
                    row.cursor += 1
                    row.succeeded += int(success)
                    row.failed += int(not success)
            with self.sessions() as db:
                return self.batch_view(db.get(QRBatch, batch_id))


@asynccontextmanager
async def delivery_runtime(service, app):
    service._app, service._loop = app, asyncio.get_running_loop()
    await service._switch_listener(service.mode())
    stopped = False

    async def run():
        while not stopped:
            try:
                await asyncio.to_thread(service.retry_cancellations, lambda: stopped)
            except Exception as exc:
                log.warning("Cancellation delivery retry failed (%s).", type(exc).__name__)
            await asyncio.to_thread(service.wake.wait, 30)
            service.wake.clear()

    task = asyncio.create_task(run())
    try:
        yield
    finally:
        stopped = True
        service.wake.set()
        await task
        await service._switch_listener("google-drive")
        service._loop = None
