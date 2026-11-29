"""Consent-gated persistent AI jobs, including access to older local effects."""

from datetime import UTC, datetime, timedelta
from enum import StrEnum
from pathlib import Path
from typing import Literal
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Cookie, Depends, HTTPException, Request, Response
from fastapi.responses import FileResponse
from pydantic import BaseModel, StrictBool, UUID4
from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, String, func, select, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base
from app.ai_providers import IDENTITY_INSTRUCTIONS, available, oriented_dimensions, print_ratio, selected_provider
from app.i18n import LocalizedError, UiMessage, translate
from app.photos import OriginalPhoto, require_result, require_session, stored_file
from app.sessions import Experience

router = APIRouter(prefix="/api/sessions/current/photos/ai", tags=["saved photo effects"])
CONSENT_VERSION = "gemini-photo-v1-2026-11"
PROVIDERS = ("gemini", "mock")


class JobState(StrEnum):
    QUEUED = "queued"
    PROCESSING = "processing"
    COMPLETED = "completed"
    FAILED = "failed"
    INTERRUPTED = "interrupted"
    CANCELED = "canceled"


class AITemplate(Base):
    __tablename__ = "ai_templates"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(80))
    description: Mapped[str] = mapped_column(String(240))
    prompt: Mapped[str]
    enabled: Mapped[bool]
    name_tr: Mapped[str] = mapped_column(String(80), server_default="")
    thumbnail: Mapped[str] = mapped_column(String(100), server_default="")


class AIJob(Base):
    __tablename__ = "ai_jobs"
    __table_args__ = (
        CheckConstraint(
            "state IN ('queued', 'processing', 'completed', 'failed', 'interrupted', 'canceled')",
            name="ai_job_state",
        ),
        CheckConstraint(
            "(state = 'completed' AND width IS NOT NULL AND height IS NOT NULL AND byte_size IS NOT NULL)"
            " OR (state <> 'completed' AND width IS NULL AND height IS NULL AND byte_size IS NULL)",
            name="ai_job_result",
        ),
        Index("ix_ai_jobs_provider_state_updated_at", "provider", "state", "updated_at"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True)
    original_id: Mapped[UUID] = mapped_column(ForeignKey("original_photos.id"))
    template_id: Mapped[str] = mapped_column(ForeignKey("ai_templates.id"))
    prompt: Mapped[str]
    provider: Mapped[str] = mapped_column(String(64))
    sends_photo: Mapped[bool]
    consented_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    state: Mapped[str] = mapped_column(String(16))
    detail: Mapped[str]
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    byte_size: Mapped[int | None]
    width: Mapped[int | None]
    height: Mapped[int | None]
    request_id: Mapped[UUID | None] = mapped_column(unique=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    deadline_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    model: Mapped[str | None] = mapped_column(String(100))
    aspect_ratio: Mapped[str | None] = mapped_column(String(4))
    image_size: Mapped[str | None] = mapped_column(String(4))
    error_code: Mapped[str | None] = mapped_column(String(24))
    consent_version: Mapped[str | None] = mapped_column(String(64))


class AIUsage(Base):
    """One row per provider attempt, including uncertain failures. Never image content or prompts."""
    __tablename__ = "ai_usage"
    __table_args__ = (Index("ix_ai_usage_started_at", "started_at"),)

    id: Mapped[UUID] = mapped_column(primary_key=True)
    job_id: Mapped[UUID] = mapped_column(ForeignKey("ai_jobs.id"))
    provider: Mapped[str] = mapped_column(String(64))
    model: Mapped[str] = mapped_column(String(100))
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    outcome: Mapped[str] = mapped_column(String(24))
    input_tokens: Mapped[int] = mapped_column(default=0)
    output_tokens: Mapped[int] = mapped_column(default=0)


class GenerateRequest(BaseModel):
    asset_id: UUID
    theme_id: str
    request_id: UUID4
    consent: StrictBool = False
    consent_version: str = ""
    consent_provider: Literal["mock", "gemini"]
    output_format: Literal["auto", "3:2", "2:3"] = "auto"


def usage_day(settings, now: datetime) -> datetime:
    return now.astimezone(ZoneInfo(settings.ai_timezone)).replace(hour=0, minute=0, second=0, microsecond=0).astimezone(UTC)


def quota_lock(db) -> None:
    # A transaction lock serializes reservations and attempts across booth processes.
    db.execute(text("SELECT pg_advisory_xact_lock(740291361)"))


def session_count(db, session_id: UUID) -> int:
    return db.scalar(select(func.count()).select_from(AIJob).join(OriginalPhoto).where(
        OriginalPhoto.session_id == session_id, AIJob.provider.in_(PROVIDERS))) or 0


def day_count(db, settings, now: datetime) -> int:
    # Reservations bound queued work; attempts independently bound API calls (including retries).
    start = usage_day(settings, now)
    jobs = db.scalar(select(func.count()).select_from(AIJob).where(
        AIJob.provider.in_(PROVIDERS), AIJob.created_at >= start)) or 0
    calls = db.scalar(select(func.count()).select_from(AIUsage).where(AIUsage.started_at >= start)) or 0
    return max(jobs, calls)


def job_view(job: AIJob) -> dict:
    code = job.error_code or job.state
    return {"id": job.id, "kind": "effect", "state": job.state, "theme_id": job.template_id,
            "messages": [UiMessage(key=f"ai.status.{code}")], "deadline_at": job.deadline_at,
            "aspect_ratio": job.aspect_ratio, "provider": job.provider}


@router.get("")
async def catalog(asset_id: UUID, request: Request, booth_customer: str | None = Cookie(default=None)):
    settings = request.app.state.settings
    with request.app.state.db() as db:
        session = require_session(db, booth_customer)
        require_result(db, session.id, asset_id, "original")
        remaining = max(0, settings.ai_max_generations_per_session - session_count(db, session.id))
        daily_remaining = max(0, settings.ai_max_generations_per_day - day_count(db, settings, datetime.now(UTC)))
        themes = [{"id": theme.id, "names": {"en": theme.name, "tr": theme.name_tr or theme.name},
                   "thumbnail": f"{router.prefix}/themes/{theme.id}/thumbnail"}
                  for theme in db.scalars(select(AITemplate).where(AITemplate.enabled, AITemplate.thumbnail != "").order_by(AITemplate.id))]
        jobs = [job_view(job) for job in db.scalars(select(AIJob).where(
            AIJob.original_id == asset_id, AIJob.provider.in_(PROVIDERS)).order_by(AIJob.created_at))]
        single = session.experience == Experience.SINGLE
    enabled, reason = await available(settings)
    if not single:
        enabled, reason = False, "singleOnly"
    if not remaining or not daily_remaining:
        enabled, reason = False, "limit"
    return {"enabled": enabled, "reason": reason, "provider": selected_provider(settings), "themes": themes,
            "remaining": remaining, "daily_remaining": daily_remaining, "jobs": jobs,
            "consent_version": CONSENT_VERSION, "timeout_seconds": settings.ai_timeout_seconds}


@router.get("/themes/{theme_id}/thumbnail")
def thumbnail(theme_id: str, request: Request):
    with request.app.state.db() as db:
        theme = db.get(AITemplate, theme_id)
        if theme is None or not theme.enabled or not theme.thumbnail:
            raise HTTPException(404)
        name = theme.thumbnail
    base = Path(__file__).parent / "assets" / "ai-themes"
    path = (base / name).resolve()
    if path.parent != base.resolve() or not path.is_file() or path.suffix != ".svg":
        raise HTTPException(404)
    return FileResponse(path, media_type="image/svg+xml")


def require_ai_configured(request: Request):
    settings = request.app.state.settings
    if selected_provider(settings) == "mock" and not settings.ai_mock_preview:
        # Preserve the retired endpoint's 404 while AI is disabled, including malformed legacy requests.
        raise LocalizedError(404, "ai.noKey")


@router.post("", status_code=202, dependencies=[Depends(require_ai_configured)])
async def generate(body: GenerateRequest, request: Request, response: Response,
                   booth_customer: str | None = Cookie(default=None)):
    settings = request.app.state.settings
    if (not body.consent or body.consent_version != CONSENT_VERSION
            or body.consent_provider != selected_provider(settings)):
        raise LocalizedError(422, "ai.status.consent")
    # Do not probe the network with an open database transaction.
    enabled, reason = await available(settings)
    with request.app.state.db.begin() as db:
        session = require_session(db, booth_customer, lock=True)
        require_result(db, session.id, body.asset_id, "original")
        if session.experience != Experience.SINGLE:
            raise LocalizedError(409, "ai.singleOnly")
        previous = db.scalar(select(AIJob).where(AIJob.request_id == body.request_id))
        if previous:
            if previous.original_id != body.asset_id:
                raise LocalizedError(409, "ai.status.requestConflict")
            response.status_code = 200
            return job_view(previous)
        if not enabled:
            raise LocalizedError(503, "ai." + reason)
        theme = db.get(AITemplate, body.theme_id)
        if theme is None or not theme.enabled or not theme.thumbnail:
            raise LocalizedError(404, "ai.status.theme")
        quota_lock(db)
        now = datetime.now(UTC)
        if (session_count(db, session.id) >= settings.ai_max_generations_per_session
                or day_count(db, settings, now) >= settings.ai_max_generations_per_day):
            raise LocalizedError(429, "ai.limit")
        pending = db.scalar(select(AIJob.id).join(OriginalPhoto).where(
            OriginalPhoto.session_id == session.id, AIJob.provider.in_(PROVIDERS),
            AIJob.state.in_((JobState.QUEUED, JobState.PROCESSING))))
        if pending:
            raise LocalizedError(409, "ai.status.pending")
        original_path = stored_file(request, "originals", body.asset_id)
        try:
            width, height = oriented_dimensions(original_path)
        except (OSError, ValueError):
            raise LocalizedError(503, "ai.status.failed") from None
        provider = selected_provider(settings)
        job = AIJob(id=uuid4(), original_id=body.asset_id, template_id=theme.id,
                    prompt=IDENTITY_INSTRUCTIONS + theme.prompt, provider=provider,
                    sends_photo=provider == "gemini", consented_at=now, consent_version=CONSENT_VERSION,
                    request_id=body.request_id, created_at=now, updated_at=now,
                    deadline_at=now + timedelta(seconds=settings.ai_timeout_seconds),
                    model=settings.ai_model, aspect_ratio=print_ratio(width, height, body.output_format),
                    image_size="2K", state=JobState.QUEUED, detail=translate("ai.status.queued"))
        db.add(job)
        view = job_view(job)
    request.app.state.ai_wake.set()
    return view


@router.get("/jobs/{job_id}")
def status(job_id: UUID, request: Request, booth_customer: str | None = Cookie(default=None)):
    with request.app.state.db() as db:
        session = require_session(db, booth_customer)
        job = db.scalar(select(AIJob).join(OriginalPhoto).where(
            AIJob.id == job_id, OriginalPhoto.session_id == session.id, AIJob.provider.in_(PROVIDERS)))
        if job is None:
            raise HTTPException(404)
        return job_view(job)


def require_completed_effect(db, session_id: UUID, job_id: UUID) -> UUID:
    result = db.scalar(select(AIJob.id).join(OriginalPhoto, AIJob.original_id == OriginalPhoto.id).where(
        AIJob.id == job_id, AIJob.state == JobState.COMPLETED, OriginalPhoto.session_id == session_id,
    ))
    if result is None:
        raise HTTPException(404, "Photo result not found.")
    return result


def completed_file(job_id: UUID, request: Request, token: str | None):
    with request.app.state.db() as db:
        session = require_session(db, token)
        result = require_completed_effect(db, session.id, job_id)
    return stored_file(request, "ai-generated", result)


@router.get("/{job_id}/preview")
def preview(job_id: UUID, request: Request, booth_customer: str | None = Cookie(default=None)):
    return FileResponse(completed_file(job_id, request, booth_customer), media_type="image/jpeg")


@router.get("/{job_id}/download")
def download(job_id: UUID, request: Request, booth_customer: str | None = Cookie(default=None)):
    return FileResponse(completed_file(job_id, request, booth_customer), media_type="image/jpeg",
                        filename="photo-booth-effect.jpg")
