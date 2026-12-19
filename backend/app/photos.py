"""Capture, preserve and serve photos for a single active booth session."""

from datetime import UTC, datetime
from pathlib import Path
from typing import Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Cookie, HTTPException, Request, Response
from fastapi.responses import FileResponse
from PIL import Image
from pydantic import BaseModel, ConfigDict, Field, UUID4, computed_field
from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, String, UniqueConstraint, select
from sqlalchemy.orm import Mapped, mapped_column

from app.creative_sequences import render_creative_sequence
from app.db import Base
from app.filmstrip import dimensions, render_filmstrip
from app.i18n import DEFAULT_LOCALE, Locale, LocalizedError, UiMessage, legacy_messages
from app.media import asset_path, jpeg_dimensions, save_jpeg, save_original
from app.multi_photo import MixedPlan, BirthdayPlan, MAX_FRAMES, NewYearPlan, SignatureStripPlan, TimeSculpturePlan, print_layout
from app.new_year_multi import print_size as new_year_print_size, render_new_year
from app.sessions import BoothSession, Experience, active_session
from app.time_sculpture import render_time_sculpture

router = APIRouter(prefix="/api/sessions/current/photos", tags=["photos"])
ResultKind = Literal["original", "filmstrip"]


class OriginalPhoto(Base):
    __tablename__ = "original_photos"
    __table_args__ = (
        UniqueConstraint("session_id", "request_id", name="original_photo_capture_request"),
        UniqueConstraint("session_id", "capture_slot", name="original_photo_capture_slot"),
        CheckConstraint("capture_slot BETWEEN 1 AND 6", name="original_photo_slot_range"),
        CheckConstraint("storage_id IS NULL OR (source = 'previous' AND storage_id <> id)",
                        name="original_photo_storage_reference"),
        Index("ix_original_photos_session_captured", "session_id", "captured_at"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True)
    session_id: Mapped[UUID] = mapped_column(ForeignKey("booth_sessions.id"))
    request_id: Mapped[UUID]
    capture_slot: Mapped[int | None]
    captured_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    byte_size: Mapped[int]
    width: Mapped[int]
    height: Mapped[int]
    source: Mapped[str] = mapped_column(String(16), server_default="camera")
    storage_id: Mapped[UUID | None] = mapped_column(ForeignKey("original_photos.id"))


class Filmstrip(Base):
    __tablename__ = "filmstrips"
    __table_args__ = (
        CheckConstraint("layout IN ('vertical', 'horizontal', 'grid')", name="filmstrip_layout"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True)
    session_id: Mapped[UUID] = mapped_column(ForeignKey("booth_sessions.id"), unique=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    byte_size: Mapped[int]
    width: Mapped[int]
    height: Mapped[int]
    layout: Mapped[str | None] = mapped_column(String(12))
    fallback_reason: Mapped[str | None]

    def filename(self, session: BoothSession) -> str:
        return "time-sculpture-poses.jpg" if self.fallback_reason else session.composition_filename


class CaptureRequest(BaseModel):
    request_id: UUID4
    slot: int | None = Field(default=None, ge=1, le=MAX_FRAMES, strict=True)


class ComposeRequest(BaseModel):
    locale: Locale = DEFAULT_LOCALE


class PhotoView(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    captured_at: datetime
    byte_size: int
    width: int
    height: int
    source: str = "camera"


class FilmstripView(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    byte_size: int
    width: int
    height: int
    fallback_reason: str | None = Field(default=None, exclude_if=lambda reason: reason is None)

    @computed_field
    @property
    def messages(self) -> list[UiMessage]:
        return legacy_messages(self.fallback_reason, "messages.sculptureFallback") if self.fallback_reason else []


class FilmstripProgress(BaseModel):
    captured: int
    required: int
    result: FilmstripView | None = None


def require_session(db, token: str | None, *, lock: bool = False):
    session = active_session(db, token, datetime.now(UTC), lock=lock)
    if session is None:
        raise HTTPException(404, "There is no active session.")
    return session


def filmstrip_session(db, token: str | None, *, lock: bool = False):
    session = require_session(db, token, lock=lock)
    if session.experience != Experience.FILMSTRIP:
        raise HTTPException(404, "There is no active filmstrip session.")
    return session


def strip_originals(db, session_id: UUID, count: int) -> list[OriginalPhoto]:
    return list(db.scalars(
        select(OriginalPhoto).where(OriginalPhoto.session_id == session_id)
        .order_by(OriginalPhoto.capture_slot.nulls_first(), OriginalPhoto.captured_at, OriginalPhoto.id).limit(count)
    ))


def saved_filmstrip(db, session_id: UUID) -> Filmstrip | None:
    return db.scalar(select(Filmstrip).where(Filmstrip.session_id == session_id))


@router.get("/live-view")
def live_view(request: Request, booth_customer: str | None = Cookie(default=None)):
    with request.app.state.db() as db:
        owner = require_session(db, booth_customer).id
    return Response(request.app.state.camera.frame(owner), media_type="image/jpeg")


@router.get("/latest", response_model=PhotoView | None)
def latest(request: Request, booth_customer: str | None = Cookie(default=None)):
    with request.app.state.db() as db:
        session = require_session(db, booth_customer)
        return db.scalar(
            select(OriginalPhoto).where(OriginalPhoto.session_id == session.id)
            .order_by(OriginalPhoto.captured_at.desc(), OriginalPhoto.id.desc()).limit(1)
        )


@router.get("/filmstrip", response_model=FilmstripProgress)
def filmstrip_progress(request: Request, booth_customer: str | None = Cookie(default=None)):
    with request.app.state.db() as db:
        session = filmstrip_session(db, booth_customer)
        count = session.capture_plan().count
        return FilmstripProgress(
            captured=len(strip_originals(db, session.id, count)), required=count,
            result=saved_filmstrip(db, session.id),
        )


@router.post("/filmstrip", response_model=FilmstripView)
def compose_filmstrip(request: Request, body: ComposeRequest | None = None,
                      booth_customer: str | None = Cookie(default=None)):
    root = request.app.state.settings.data_root
    locale = body.locale if body else DEFAULT_LOCALE
    with request.app.state.db.begin() as db:
        session = filmstrip_session(db, booth_customer, lock=True)
        existing = saved_filmstrip(db, session.id)
        try:
            if existing is not None and asset_path(root, "processed", existing.id).is_file():
                return existing
            plan = session.capture_plan()
            originals = strip_originals(db, session.id, plan.count)
            if len(originals) != plan.count:
                raise LocalizedError(409, "messages.takeAll", count=plan.count)
            paths = [stored_asset_path(root, "originals", photo.id, db=db) for photo in originals]
            fallback = None
            if isinstance(plan, TimeSculpturePlan):
                sculpture = render_time_sculpture(paths, locale)
                jpeg, fallback = sculpture.jpeg, sculpture.fallback_reason
            elif isinstance(plan, SignatureStripPlan):
                jpeg = render_filmstrip(paths, plan)
            elif isinstance(plan, MixedPlan):
                from app.mixed_multi import render_mixed
                jpeg = render_mixed(paths)
            elif isinstance(plan, BirthdayPlan):
                from app.birthday import render
                jpeg = render(paths, plan)
            elif isinstance(plan, NewYearPlan):
                jpeg = render_new_year(paths, plan)
            else:
                jpeg = render_creative_sequence(paths, plan, locale)
            layout = print_layout(plan)
            width, height = new_year_print_size(plan.template) if isinstance(plan, NewYearPlan) else dimensions(layout)
            if isinstance(plan, BirthdayPlan):
                from app.birthday import size
                width, height = size(plan.template)
            if isinstance(plan, MixedPlan):
                from app.mixed_multi import PRINT_SIZE
                width, height = PRINT_SIZE
            result = existing or Filmstrip(
                id=uuid4(), session_id=session.id, width=width, height=height,
                created_at=datetime.now(UTC), layout=layout if session.multi_photo_plan is not None else None,
            )
            result.byte_size = len(jpeg)
            result.fallback_reason = fallback
            db.add(result)
            db.flush()
            save_jpeg(root, "processed", result.id, jpeg)
            return result
        except (OSError, ValueError, Image.DecompressionBombError):
            raise HTTPException(503, "Could not create the composition. Your originals are saved. Try again.") from None


@router.post("", status_code=201, response_model=PhotoView)
def capture(body: CaptureRequest, request: Request, response: Response,
            booth_customer: str | None = Cookie(default=None)):
    from app.session_operations import observe_operation
    with observe_operation(request, booth_customer, "photography"):
        return capture_photo(body, request, response, booth_customer)


def capture_photo(body, request, response, booth_customer):
    # Prevent concurrently finishing this session or repeating the same shutter request.
    with request.app.state.db.begin() as db:
        session = require_session(db, booth_customer, lock=True)
        multi_photo = session.experience == Experience.FILMSTRIP
        if not multi_photo and body.slot is not None:
            raise HTTPException(422, "Frame positions are available in Multi-Photo Studio.")
        existing = db.scalar(select(OriginalPhoto).where(
            OriginalPhoto.session_id == session.id, OriginalPhoto.request_id == body.request_id,
        ))
        if existing is not None:
            if body.slot is not None and existing.capture_slot not in (None, body.slot):
                raise HTTPException(409, "This capture request belongs to another frame.")
            response.status_code = 200
            return existing
        slot = None
        if multi_photo:
            count = session.capture_plan().count
            originals = strip_originals(db, session.id, count)
            slot = body.slot if body.slot is not None else len(originals) + 1
            if slot <= len(originals):
                response.status_code = 200
                return originals[slot - 1]
            if slot > count or slot != len(originals) + 1:
                raise HTTPException(409, "This frame is outside the remaining capture sequence.")
        if session.is_test and request.app.state.camera.status().state != "ready":
            raise LocalizedError(409, "developer.cameraDisconnected")
        jpeg = request.app.state.camera.capture(session.id)
        return persist_capture(db, request.app.state.settings.data_root, session, body.request_id, jpeg, slot)


def persist_capture(db, root, session, request_id, jpeg, slot=None, source="camera"):
    try:
        width, height = jpeg_dimensions(jpeg)
    except ValueError:
        raise HTTPException(502, "The camera returned an invalid JPEG.") from None
    photo = OriginalPhoto(id=uuid4(), session_id=session.id, request_id=request_id, capture_slot=slot,
                          captured_at=datetime.now(UTC), byte_size=len(jpeg), width=width, height=height, source=source)
    db.add(photo)
    db.flush()
    try:
        save_original(root, photo.id, jpeg)
    except (OSError, ValueError):
        raise HTTPException(503, "Could not save the photo. Ask the booth operator to check storage.") from None
    return photo


def store_capture(request, token, request_id, jpeg, source):
    with request.app.state.db.begin() as db:
        session = require_session(db, token, lock=True)
        if not session.is_test or session.experience != Experience.SINGLE:
            raise LocalizedError(404, "developer.disabled")
        existing = db.scalar(select(OriginalPhoto).where(OriginalPhoto.session_id == session.id,
                                                      OriginalPhoto.request_id == request_id))
        return existing or persist_capture(db, request.app.state.settings.data_root, session, request_id, jpeg, source=source)


def stored_asset_path(root: Path, area: str, asset_id: UUID, *, db=None) -> Path:
    """Resolve session-owned photo IDs to their immutable original file."""
    if area == "originals":
        if db is None:
            raise ValueError("A database session is required to resolve an original photo")
        photo = db.get(OriginalPhoto, asset_id)
        if photo is None:
            raise FileNotFoundError("Original photo record not found")
        asset_id = photo.storage_id or photo.id
    return asset_path(root, area, asset_id)


def stored_file(request: Request, area: str, asset_id: UUID, *, db=None) -> Path:
    try:
        path = stored_asset_path(request.app.state.settings.data_root, area, asset_id, db=db)
        if not path.is_file():
            raise HTTPException(404, "Photo file not found.")
    except (OSError, ValueError):
        raise HTTPException(404, "Photo file not found.") from None
    return path


def require_result(db, session_id: UUID, asset_id: UUID, kind: ResultKind) -> UUID:
    model = OriginalPhoto if kind == "original" else Filmstrip
    asset = db.scalar(select(model.id).where(model.id == asset_id, model.session_id == session_id))
    if asset is None:
        raise HTTPException(404, "Photo not found.")
    return asset


def owned_photo(request: Request, token: str | None, photo_id: UUID, *, final=False) -> Path:
    with request.app.state.db.begin() as db:
        session = require_session(db, token)
        photo = db.scalar(select(OriginalPhoto.id).where(
            OriginalPhoto.id == photo_id, OriginalPhoto.session_id == session.id,
        ))
        if photo is None:
            raise HTTPException(404, "Photo not found.")
        path = stored_file(request, "originals", photo_id, db=db)
        if final:
            from app.session_operations import remember_final_image
            remember_final_image(db, session.id, "original", photo_id)
        return path


def owned_filmstrip(request: Request, token: str | None, strip_id: UUID) -> tuple[Path, str]:
    with request.app.state.db() as db:
        session = filmstrip_session(db, token)
        result = saved_filmstrip(db, session.id)
        if result is None or result.id != strip_id:
            raise HTTPException(404, "Composition not found.")
        filename = result.filename(session)
    return stored_file(request, "processed", strip_id), filename


@router.get("/filmstrip/{strip_id}/preview")
def preview_filmstrip(strip_id: UUID, request: Request, booth_customer: str | None = Cookie(default=None)):
    path, _ = owned_filmstrip(request, booth_customer, strip_id)
    return FileResponse(path, media_type="image/jpeg")


@router.get("/filmstrip/{strip_id}/download")
def download_filmstrip(strip_id: UUID, request: Request, booth_customer: str | None = Cookie(default=None)):
    path, filename = owned_filmstrip(request, booth_customer, strip_id)
    return FileResponse(path, media_type="image/jpeg", filename=filename)


@router.get("/{photo_id}/preview")
def preview(photo_id: UUID, request: Request, booth_customer: str | None = Cookie(default=None)):
    return FileResponse(owned_photo(request, booth_customer, photo_id), media_type="image/jpeg")


@router.get("/{photo_id}/download")
def download(photo_id: UUID, request: Request, booth_customer: str | None = Cookie(default=None)):
    return FileResponse(owned_photo(request, booth_customer, photo_id, final=True), media_type="image/jpeg",
                        filename="photo-booth.jpg")


class BirthdayName(BaseModel):
    name: str


@router.patch("/birthday", response_model=BirthdayPlan)
def birthday_name(body: BirthdayName, request: Request, booth_customer: str | None = Cookie(default=None)):
    with request.app.state.db.begin() as db:
        session = filmstrip_session(db, booth_customer, lock=True)
        plan = session.capture_plan()
        if not isinstance(plan, BirthdayPlan) or saved_filmstrip(db, session.id):
            raise HTTPException(409, "Birthday personalization is finalized or unavailable")
        try:
            updated = BirthdayPlan(**{**plan.model_dump(), "name":body.name})
        except ValueError:
            raise HTTPException(422, "Use at most 32 visible characters") from None
        session.multi_photo_plan = updated.model_dump(mode="json")
        return updated


@router.post("/birthday/preview")
def birthday_review(request: Request, booth_customer: str | None = Cookie(default=None)):
    from app.birthday import render
    with request.app.state.db() as db:
        session = filmstrip_session(db, booth_customer)
        plan = session.capture_plan()
        if not isinstance(plan, BirthdayPlan):
            raise HTTPException(404, "No birthday session")
        originals = strip_originals(db, session.id, 4)
        if len(originals) != 4:
            raise HTTPException(409, "Four photographs required")
        paths = [stored_asset_path(request.app.state.settings.data_root,"originals",p.id,db=db) for p in originals]
        return Response(render(paths,plan,True),media_type="image/jpeg",headers={"Cache-Control":"no-store"})
