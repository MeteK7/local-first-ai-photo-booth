"""Consent-gated persistent AI jobs, including access to older local effects."""

from datetime import UTC, datetime, timedelta
from enum import StrEnum
from pathlib import Path
from typing import Literal
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Cookie, Depends, HTTPException, Request, Response
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field, StrictBool, StrictInt, UUID4, model_validator
from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, String, case, func, select, text
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.dialects.postgresql import JSONB

from app.db import Base
from app.ai_providers import IDENTITY_INSTRUCTIONS, available, oriented_dimensions, print_ratio, selected_provider
from app.i18n import DEFAULT_LOCALE, Locale, LocalizedError, UiMessage, translate
from app.photos import OriginalPhoto, require_result, require_session, stored_file
from app.sessions import Experience
from app.developer import test_provider_name
from app.time_machine import MIN_YEAR, year_prompt, year_selection
from app.ai_theme_prompts import CROWD_THEME, CROWD_REFERENCE_SHA256, identity_for_theme
from app.limited_edition import THEME_ID as LIMITED_THEME, framing_prompt, packaging_prompt

router = APIRouter(prefix="/api/sessions/current/photos/ai", tags=["saved photo effects"])
CONSENT_VERSION = "gemini-photo-v1-2026-11"
PROVIDERS = ("gemini", "mock", "local-crowd")
THEME_ORDER = ("time-machine", "astronaut", "scientist", "red-carpet", "superhero", "tiny-world", "coffee-adventure", CROWD_THEME, LIMITED_THEME,
               "internet-cafe-2005")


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
        Index("ix_ai_jobs_original_created", "original_id", "created_at"),
        CheckConstraint("year IS NULL OR (template_id = 'time-machine' AND year >= 1920)",
                        name="ai_job_year"),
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
    is_test: Mapped[bool] = mapped_column(server_default="false")
    test_config: Mapped[dict | None] = mapped_column(JSONB(none_as_null=True))
    prompt_version: Mapped[str] = mapped_column(String(64), server_default="1")
    reference_sha256: Mapped[str | None] = mapped_column(String(64))
    locale: Mapped[str] = mapped_column(String(2), server_default=DEFAULT_LOCALE)
    year: Mapped[int | None]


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
    is_test: Mapped[bool] = mapped_column(server_default="false")


class DeveloperLiveQuotaReset(Base):
    """An administrator's allowance reset; provider usage remains intact."""
    __tablename__ = "developer_live_quota_resets"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    reset_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    admin_user_id: Mapped[UUID] = mapped_column(ForeignKey("admin_users.id"))


class GenerateRequest(BaseModel):
    asset_id: UUID
    theme_id: str
    request_id: UUID4
    consent: StrictBool = False
    consent_version: str = ""
    consent_provider: Literal["mock", "gemini"]
    output_format: Literal["auto", "3:2", "2:3"] = "auto"
    locale: Locale = DEFAULT_LOCALE
    year: StrictInt | None = Field(default=None, ge=MIN_YEAR)

    @model_validator(mode="after")
    def valid_year(self):
        if self.theme_id == "time-machine":
            if self.year is None or self.year > year_selection()["max"]:
                raise ValueError("Time Machine requires a year between 1920 and the current year.")
        elif self.year is not None:
            raise ValueError("Year selection is only available for Time Machine.")
        return self


def usage_day(settings, now: datetime) -> datetime:
    return now.astimezone(ZoneInfo(settings.ai_timezone)).replace(hour=0, minute=0, second=0, microsecond=0).astimezone(UTC)


def quota_lock(db) -> None:
    # A transaction lock serializes reservations and attempts across booth processes.
    db.execute(text("SELECT pg_advisory_xact_lock(740291361)"))


def session_count(db, session_id: UUID) -> int:
    return db.scalar(select(func.count()).select_from(AIJob).join(OriginalPhoto).where(
        OriginalPhoto.session_id == session_id, AIJob.provider.in_(PROVIDERS), AIJob.is_test.is_(False))) or 0


def day_count(db, settings, now: datetime) -> int:
    # Reservations bound queued work; attempts independently bound API calls (including retries).
    start = usage_day(settings, now)
    jobs = db.scalar(select(func.count()).select_from(AIJob).where(
        AIJob.provider.in_(PROVIDERS), AIJob.created_at >= start, AIJob.is_test.is_(False))) or 0
    calls = db.scalar(select(func.count()).select_from(AIUsage).where(AIUsage.started_at >= start, AIUsage.is_test.is_(False))) or 0
    return max(jobs, calls)


def live_test_count(db, settings, now, *, reservations=False):
    start = usage_day(settings, now)
    reset_at = db.scalar(select(func.max(DeveloperLiveQuotaReset.reset_at)).where(
        DeveloperLiveQuotaReset.reset_at >= start, DeveloperLiveQuotaReset.reset_at <= now))
    calls = db.scalar(select(func.count()).select_from(AIUsage).where(AIUsage.is_test,
        AIUsage.provider == "gemini", AIUsage.started_at >= (reset_at or start))) or 0
    if reservations:
        # A reset must not free slots already reserved by queued work.
        calls += db.scalar(select(func.count()).select_from(AIJob).where(AIJob.is_test,
            AIJob.test_config["mode"].astext == "live", AIJob.state == JobState.QUEUED,
            AIJob.created_at >= start, AIJob.provider != "local-crowd")) or 0
    return calls


def test_timeout(settings, config):
    import math
    if config and config["mode"] == "simulate":
        delay = math.ceil(config["delay"])
        return max(5, delay) if config["outcome"] == "timeout" else max(settings.ai_timeout_seconds, delay + 5)
    return settings.ai_timeout_seconds


async def configuration_available(settings, config):
    if config is None:
        return await available(settings)
    if config["mode"] != "live":
        return True, "mock"
    if not settings.gemini_api_key.get_secret_value():
        return False, "noKey"
    return await available(settings.model_copy(update={"ai_provider": "gemini"}))


def job_view(job: AIJob) -> dict:
    code = job.error_code or job.state
    return {"id": job.id, "kind": "effect", "state": job.state, "theme_id": job.template_id,
            "messages": [UiMessage(key=f"ai.status.{code}")], "deadline_at": job.deadline_at,
            "aspect_ratio": job.aspect_ratio, "provider": job.provider, "year": job.year}


@router.get("")
async def catalog(asset_id: UUID, request: Request, booth_customer: str | None = Cookie(default=None)):
    settings = request.app.state.settings
    with request.app.state.db() as db:
        session = require_session(db, booth_customer)
        config = session.test_config if session.is_test else None
        require_result(db, session.id, asset_id, "original")
        remaining = max(0, settings.ai_max_generations_per_session - session_count(db, session.id))
        daily_remaining = max(0, settings.ai_max_generations_per_day - day_count(db, settings, datetime.now(UTC)))
        unlimited = bool(config and config["mode"] != "live")
        if config:
            remaining = daily_remaining = max(0, settings.developer_live_daily_cap - live_test_count(db, settings, datetime.now(UTC), reservations=True))
        theme_order = case({theme: position for position, theme in enumerate(THEME_ORDER)},
                           value=AITemplate.id, else_=len(THEME_ORDER))
        themes = [{"id": theme.id, "names": {"en": theme.name, "tr": theme.name_tr or theme.name},
                   "processing": "local" if settings.crowd_local_renderer and theme.id == CROWD_THEME
                       and (not config or config["mode"] == "live")
                       and (test_provider_name(config) if config else selected_provider(settings)) != "mock" else "external",
                   "thumbnail": f"{router.prefix}/themes/{theme.id}/thumbnail",
                   **({"year_selection": year_selection()} if theme.id == "time-machine" else {})}
                  for theme in db.scalars(select(AITemplate).where(AITemplate.enabled, AITemplate.thumbnail != "").order_by(theme_order, AITemplate.id))]
        jobs = [job_view(job) for job in db.scalars(select(AIJob).where(
            AIJob.original_id == asset_id, AIJob.provider.in_(PROVIDERS)).order_by(AIJob.created_at))]
        single = session.experience == Experience.SINGLE
    enabled, reason = await configuration_available(settings, config)
    if not single:
        enabled, reason = False, "singleOnly"
    if not unlimited and (not remaining or not daily_remaining):
        enabled, reason = False, "testLimit" if config else "limit"
    return {"enabled": enabled, "reason": reason, "provider": test_provider_name(config) if config else selected_provider(settings), "themes": themes,
            "remaining": remaining, "daily_remaining": daily_remaining, "jobs": jobs,
            "consent_version": CONSENT_VERSION, "timeout_seconds": test_timeout(settings, config),
            "test_unlimited": unlimited, "test_mode": config["mode"] if config else None,
            "test_notice": "developer.replayFallback" if config and config["mode"] == "replay" and config["allow_live"]
                else "developer.replayNotice" if config and config["mode"] == "replay"
                else "developer.simulateNotice" if config and config["mode"] == "simulate" else None}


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
    token = request.cookies.get("booth_customer")
    if token:
        from app.sessions import active_session
        with request.app.state.db() as db:
            session = active_session(db, token, datetime.now(UTC))
            if session and session.is_test:
                return
    if selected_provider(settings) == "mock" and not settings.ai_mock_preview:
        # Preserve the retired endpoint's 404 while AI is disabled, including malformed legacy requests.
        raise LocalizedError(404, "ai.noKey")


@router.post("", status_code=202, dependencies=[Depends(require_ai_configured)])
async def generate(body: GenerateRequest, request: Request, response: Response,
                   booth_customer: str | None = Cookie(default=None)):
    settings = request.app.state.settings
    with request.app.state.db() as db:
        owner = require_session(db, booth_customer)
        config = owner.test_config if owner.is_test else None
    provider_name = test_provider_name(config) if config else selected_provider(settings)
    if (not body.consent or body.consent_version != CONSENT_VERSION
            or body.consent_provider != provider_name):
        raise LocalizedError(422, "ai.status.consent")
    use_local_crowd = (settings.crowd_local_renderer and body.theme_id == CROWD_THEME and provider_name != "mock"
                       and (not config or config["mode"] == "live"))
    # A local crowd job must never probe or upload to the external provider.
    enabled, reason = (True, "ready") if use_local_crowd else await configuration_available(settings, config)
    with request.app.state.db.begin() as db:
        session = require_session(db, booth_customer, lock=True)
        require_result(db, session.id, body.asset_id, "original")
        if session.experience != Experience.SINGLE:
            raise LocalizedError(409, "ai.singleOnly")
        previous = db.scalar(select(AIJob).where(AIJob.request_id == body.request_id))
        if previous:
            if (previous.original_id != body.asset_id or previous.template_id != body.theme_id
                    or previous.year != body.year
                    or body.theme_id == LIMITED_THEME and previous.locale != body.locale):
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
        if not session.is_test and (session_count(db, session.id) >= settings.ai_max_generations_per_session
                or day_count(db, settings, now) >= settings.ai_max_generations_per_day):
            raise LocalizedError(429, "ai.limit")
        if not use_local_crowd and config and config["mode"] == "live" and live_test_count(db, settings, now, reservations=True) >= settings.developer_live_daily_cap:
            raise LocalizedError(429, "developer.liveLimit")
        pending = db.scalar(select(AIJob.id).join(OriginalPhoto).where(
            OriginalPhoto.session_id == session.id, AIJob.provider.in_(PROVIDERS),
            AIJob.state.in_((JobState.QUEUED, JobState.PROCESSING))))
        if pending:
            raise LocalizedError(409, "ai.status.pending")
        original_path = stored_file(request, "originals", body.asset_id, db=db)
        try:
            width, height = oriented_dimensions(original_path)
        except (OSError, ValueError):
            raise LocalizedError(503, "ai.status.failed") from None
        provider = "local-crowd" if use_local_crowd else provider_name
        from app.crowd_provider import VERSION as CROWD_VERSION, INSTRUCTIONS as LOCAL_CROWD_INSTRUCTIONS
        aspect_ratio = print_ratio(width, height, body.output_format)
        # Crowd's catalog now contains the complete approved source/style prompt.
        identity = (LOCAL_CROWD_INSTRUCTIONS if use_local_crowd else
                    "" if theme.id == CROWD_THEME else identity_for_theme(theme.id, IDENTITY_INSTRUCTIONS))
        job = AIJob(id=uuid4(), original_id=body.asset_id, template_id=theme.id,
                    prompt=identity + theme.prompt
                        + (framing_prompt(aspect_ratio) + packaging_prompt(body.locale) if theme.id == LIMITED_THEME else "")
                        + (year_prompt(body.year) if body.year is not None else ""),
                    reference_sha256=CROWD_REFERENCE_SHA256 if theme.id == CROWD_THEME and not use_local_crowd else None,
                    year=body.year, locale=body.locale, provider=provider,
                    sends_photo=provider == "gemini", consented_at=now, consent_version=CONSENT_VERSION,
                    request_id=body.request_id, created_at=now, updated_at=now,
                    deadline_at=now + timedelta(seconds=test_timeout(settings, config)),
                    model=CROWD_VERSION if use_local_crowd else settings.ai_model, aspect_ratio=aspect_ratio,
                    image_size="4K" if use_local_crowd else "2K", state=JobState.QUEUED, detail=translate("ai.status.queued"),
                    is_test=session.is_test, test_config=config, prompt_version=CROWD_VERSION if use_local_crowd else settings.ai_prompt_version)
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
