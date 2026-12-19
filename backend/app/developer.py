"""Temporary, authenticated developer controls over the existing booth pipeline."""

import asyncio
import logging
from contextlib import asynccontextmanager, suppress
from datetime import UTC, datetime, timedelta
from io import BytesIO
from pathlib import Path
from threading import RLock
from uuid import UUID, uuid4

from fastapi import APIRouter, Cookie, Request
from fastapi.responses import FileResponse
from PIL import Image, ImageOps
from pydantic import BaseModel, StrictBool
from sqlalchemy import select

from app.admin import require_admin
from app.ai_providers import AIFailure, upload_copy
from app.config import ROOT
from app.developer_providers import ReplayStore
from app.i18n import LocalizedError
from app.media import asset_path, jpeg_dimensions
from app.photos import OriginalPhoto, PhotoView, require_session, stored_asset_path
from app.sessions import BoothSession, Experience, State

router = APIRouter(tags=["developer testing"])
log = logging.getLogger("uvicorn.error")
FILE_PRINTER = "__developer_file__"


class DeveloperMode:
    def __init__(self, settings, sessions, clock=lambda: datetime.now(UTC)):
        self.settings, self.sessions, self.clock = settings, sessions, clock
        self.lock = RLock()
        self.enabled = self.real_printing = False
        self.drive_uploads = False
        self.expires_at = None
        self.boot_id = str(uuid4())

    def active(self):
        with self.sessions() as db:
            return db.scalar(select(BoothSession.id).where(
                BoothSession.state == State.ACTIVE, BoothSession.expires_at > self.clock()).limit(1)) is not None

    def audit(self, action, value, reason):
        line = f"{self.clock().isoformat()} {action}={str(value).lower()} reason={reason}"
        log.info("Developer switch: %s", line)
        path = self.settings.data_root / "developer-mode.log"
        try:
            path.parent.mkdir(parents=True, exist_ok=True)
            with path.open("a", encoding="utf-8") as stream:
                stream.write(line + "\n")
        except OSError:
            log.warning("Developer audit file is unavailable.")
            if value:
                raise LocalizedError(503, "developer.auditFailed") from None

    def reset(self):
        with self.lock:
            self.enabled = self.real_printing = False
            self.drive_uploads = False
            self.expires_at = None
            with self.sessions.begin() as db:
                for session in db.scalars(select(BoothSession).where(BoothSession.is_test, BoothSession.state == State.ACTIVE)):
                    session.finish(State.CANCELED, self.clock())
            self.audit("mode", False, "startup")

    def refresh(self):
        with self.lock:
            if self.enabled and self.clock() >= self.expires_at and not self.active():
                self.audit("mode", False, "timeout")
                if self.real_printing:
                    self.audit("real_printing", False, "timeout")
                self.enabled = self.real_printing = False
                self.drive_uploads = False
                self.expires_at = None

    def switch(self, enabled, real_printing=None):
        with self.lock:
            self.refresh()
            if self.active():
                raise LocalizedError(409, "developer.activeSession")
            if enabled != self.enabled:
                self.audit("mode", enabled, "operator")
                if self.real_printing:
                    self.audit("real_printing", False, "mode_switch")
                self.enabled, self.real_printing = enabled, False
                self.drive_uploads = False
                self.expires_at = self.clock() + timedelta(minutes=self.settings.developer_timeout_minutes) if enabled else None
            if real_printing is not None and real_printing != self.real_printing:
                if not self.enabled:
                    raise LocalizedError(409, "developer.disabled")
                self.audit("real_printing", real_printing, "operator")
                self.real_printing = real_printing

    def snapshot(self):
        self.refresh()
        if not self.enabled:
            return None
        return {"mode": self.settings.developer_ai_mode,
                "delay": self.settings.developer_simulate_delay_seconds,
                "outcome": self.settings.developer_simulate_outcome,
                "allow_live": self.settings.developer_replay_allow_live,
                "boot_id": self.boot_id, "real_printing": self.real_printing}

    def view(self):
        with self.lock:
            self.refresh()
            return {"enabled": self.enabled, "expires_at": self.expires_at,
                    "pending_off": bool(self.enabled and self.clock() >= self.expires_at),
                    "real_printing": self.real_printing, "active_session": self.active(),
                    "mode": self.settings.developer_ai_mode, "delay": self.settings.developer_simulate_delay_seconds,
                    "outcome": self.settings.developer_simulate_outcome,
                    "allow_live": self.settings.developer_replay_allow_live,
                    "live_daily_cap": self.settings.developer_live_daily_cap}


@asynccontextmanager
async def developer_timer(runtime):
    async def run():
        while True:
            await asyncio.sleep(1)
            try:
                await asyncio.to_thread(runtime.refresh)
            except Exception as exc:
                log.warning("Developer expiry check failed (%s).", type(exc).__name__)
    task = asyncio.create_task(run())
    try:
        yield
    finally:
        task.cancel()
        with suppress(asyncio.CancelledError):
            await task


def test_provider_name(config):
    return "gemini" if config["mode"] == "live" or config["mode"] == "replay" and config["allow_live"] else "mock"


def require_test(db, token, *, lock=False):
    session = require_session(db, token, lock=lock)
    if not session.is_test or session.experience != Experience.SINGLE:
        raise LocalizedError(404, "developer.disabled")
    return session


@router.get("/api/developer/status")
def public_status(request: Request):
    state = request.app.state.developer.view()
    return {key: state[key] for key in ("enabled", "expires_at", "pending_off", "mode")}


@router.get("/api/admin/developer")
def admin_status(request: Request, booth_admin: str | None = Cookie(default=None)):
    settings = request.app.state.settings
    with request.app.state.db() as db:
        require_admin(db, booth_admin)
        from app.ai_photos import AIJob, live_test_count
        live_remaining = max(0, settings.developer_live_daily_cap - live_test_count(
            db, settings, datetime.now(UTC), reservations=True))
        results = [{"id": job.id, "theme": job.template_id, "model": job.model, "prompt_version": job.prompt_version}
                   for job in db.scalars(select(AIJob).where(AIJob.provider == "gemini", AIJob.sends_photo,
                       AIJob.state == "completed").order_by(AIJob.created_at.desc()).limit(30))]
    return {**request.app.state.developer.view(), "live_daily_remaining": live_remaining,
            "replay_entries": len(ReplayStore(settings).entries()),
            "replay_results": results, "samples_folder": str(settings.developer_samples_dir or settings.data_root / "developer-samples"),
            "prints_folder": str(settings.data_root / "test-prints")}


class SwitchRequest(BaseModel):
    enabled: StrictBool
    real_printing: StrictBool | None = None


@router.put("/api/admin/developer")
def switch(body: SwitchRequest, request: Request, booth_admin: str | None = Cookie(default=None)):
    with request.app.state.db() as db:
        require_admin(db, booth_admin)
    request.app.state.developer.switch(body.enabled, body.real_printing)
    return admin_status(request, booth_admin)


@router.post("/api/admin/developer/live-quota/reset")
def reset_live_quota(request: Request, booth_admin: str | None = Cookie(default=None)):
    from app.ai_photos import DeveloperLiveQuotaReset, quota_lock

    with request.app.state.db.begin() as db:
        admin = require_admin(db, booth_admin)
        quota_lock(db)
        db.add(DeveloperLiveQuotaReset(reset_at=datetime.now(UTC), admin_user_id=admin.id))
    return admin_status(request, booth_admin)


def samples(settings):
    builtins = {"portrait": ROOT / "frontend/e2e/fixtures/fictional-customer.jpg",
                "landscape": ROOT / "frontend/e2e/fixtures/fictional-customer.jpg",
                "group": ROOT / "backend/app/assets/motion-study-sample.jpg"}
    folder = (settings.developer_samples_dir or settings.data_root / "developer-samples").resolve()
    if folder.is_dir():
        for path in sorted(folder.iterdir()):
            if path.suffix.lower() in (".jpg", ".jpeg", ".png", ".webp") and not path.is_symlink() and path.resolve().parent == folder:
                builtins["local:" + path.name] = path
    return builtins


def eligible_previous(db, settings):
    cutoff = datetime.now(UTC) - timedelta(hours=settings.developer_previous_hours)
    return [photo for photo in db.scalars(select(OriginalPhoto).where(
            OriginalPhoto.captured_at >= cutoff, OriginalPhoto.storage_id.is_(None))
            .order_by(OriginalPhoto.captured_at.desc()).limit(30))
            if asset_path(settings.data_root, "originals", photo.id).is_file()]


@router.get("/api/sessions/current/developer/photos")
def sources(request: Request, booth_customer: str | None = Cookie(default=None)):
    settings = request.app.state.settings
    with request.app.state.db() as db:
        require_test(db, booth_customer)
        previous = [{"id": str(photo.id), "captured_at": photo.captured_at, "width": photo.width, "height": photo.height}
                    for photo in eligible_previous(db, settings)]
    return {"previous": previous, "samples": [{"id": key, "name": path.stem} for key, path in samples(settings).items() if path.is_file()]}


class SourceRequest(BaseModel):
    request_id: UUID
    source: str
    photo_id: UUID | None = None
    sample: str | None = None


def clean_import(content):
    if len(content) > 32 * 1024 * 1024:
        raise LocalizedError(413, "developer.invalidImage")
    try:
        with Image.open(BytesIO(content)) as image:
            if image.width * image.height > 50_000_000 or image.format not in ("JPEG", "PNG", "WEBP"):
                raise ValueError()
            if image.format == "JPEG":
                image.verify(); jpeg_dimensions(content)
                return content
            clean = ImageOps.exif_transpose(image).convert("RGB")
            stream = BytesIO(); clean.save(stream, "JPEG", quality=95)
            return stream.getvalue()
    except (OSError, ValueError, Image.DecompressionBombError):
        raise LocalizedError(422, "developer.invalidImage") from None


@router.post("/api/sessions/current/developer/photos", response_model=PhotoView, status_code=201)
def choose_source(body: SourceRequest, request: Request, booth_customer: str | None = Cookie(default=None)):
    settings = request.app.state.settings
    with request.app.state.db.begin() as db:
        session = require_test(db, booth_customer, lock=True)
        existing = db.scalar(select(OriginalPhoto).where(OriginalPhoto.session_id == session.id,
                                                      OriginalPhoto.request_id == body.request_id))
        if existing is not None:
            return existing
        if body.source == "previous":
            photo = next((photo for photo in eligible_previous(db, settings) if photo.id == body.photo_id), None)
            if photo is None:
                raise LocalizedError(404, "developer.photoMissing")
            reused = OriginalPhoto(id=uuid4(), session_id=session.id, request_id=body.request_id,
                captured_at=datetime.now(UTC), byte_size=photo.byte_size, width=photo.width, height=photo.height,
                source="previous", storage_id=photo.storage_id or photo.id)
            db.add(reused)
            db.flush()
            return reused
        elif body.source == "sample":
            path = samples(settings).get(body.sample)
            if path is None or not path.is_file():
                raise LocalizedError(404, "developer.photoMissing")
            if path.stat().st_size > 32 * 1024 * 1024:
                raise LocalizedError(413, "developer.invalidImage")
            content = clean_import(path.read_bytes())
            if body.sample == "landscape":
                with Image.open(BytesIO(content)) as image:
                    canvas = ImageOps.pad(image, (900, 600), color="#263244")
                    stream = BytesIO(); canvas.save(stream, "JPEG", quality=95); content = stream.getvalue()
        else:
            raise LocalizedError(422, "developer.invalidImage")
    from app.photos import store_capture
    return store_capture(request, booth_customer, body.request_id, content, body.source)


@router.post("/api/sessions/current/developer/import", response_model=PhotoView, status_code=201)
async def import_source(request: Request, request_id: UUID, booth_customer: str | None = Cookie(default=None)):
    with request.app.state.db() as db:
        require_test(db, booth_customer)
    content = bytearray()
    async for chunk in request.stream():
        content.extend(chunk)
        if len(content) > 32 * 1024 * 1024:
            raise LocalizedError(413, "developer.invalidImage")
    jpeg = await asyncio.to_thread(clean_import, bytes(content))
    from app.photos import store_capture
    return await asyncio.to_thread(store_capture, request, booth_customer, request_id, jpeg, "imported")


@router.post("/api/admin/developer/replay/{job_id}")
def save_replay(job_id: UUID, request: Request, booth_admin: str | None = Cookie(default=None)):
    from app.ai_photos import AIJob
    settings = request.app.state.settings
    with request.app.state.db() as db:
        require_admin(db, booth_admin)
        job = db.get(AIJob, job_id)
        if job is None or job.state != "completed" or job.provider != "gemini" or not job.sends_photo:
            raise LocalizedError(404, "developer.realResultOnly")
        try:
            photo = upload_copy(stored_asset_path(settings.data_root, "originals", job.original_id, db=db).read_bytes(), settings.ai_input_max_edge)
            image = asset_path(settings.data_root, "ai-generated", job.id).read_bytes()
        except (OSError, ValueError, AIFailure):
            raise LocalizedError(404, "developer.photoMissing") from None
        key, metadata = ReplayStore.identity(photo, job.template_id, job.model, job.prompt, job.prompt_version, job.aspect_ratio, job.image_size, job.reference_sha256)
    ReplayStore(settings).save(key, metadata, image)
    return {"key": key}


@router.get("/api/admin/developer/results/{job_id}/preview")
def preview_real_result(job_id: UUID, request: Request, booth_admin: str | None = Cookie(default=None)):
    from app.ai_photos import AIJob
    with request.app.state.db() as db:
        require_admin(db, booth_admin)
        job = db.get(AIJob, job_id)
        if job is None or job.state != "completed" or job.provider != "gemini" or not job.sends_photo:
            raise LocalizedError(404, "developer.realResultOnly")
    path = asset_path(request.app.state.settings.data_root, "ai-generated", job_id)
    if not path.is_file():
        raise LocalizedError(404, "developer.photoMissing")
    return FileResponse(path, media_type="image/jpeg")


@router.delete("/api/admin/developer/replay")
def clear_replay(request: Request, booth_admin: str | None = Cookie(default=None)):
    with request.app.state.db() as db:
        require_admin(db, booth_admin)
    with request.app.state.developer.lock:
        if request.app.state.developer.active():
            raise LocalizedError(409, "developer.activeSession")
        return {"removed": ReplayStore(request.app.state.settings).clear()}
