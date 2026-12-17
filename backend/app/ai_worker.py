"""Drain persistent AI jobs. Provider I/O always runs after transactions close."""

import asyncio
import logging
from contextlib import asynccontextmanager, suppress
from datetime import UTC, datetime
from threading import Event
from uuid import uuid4

from sqlalchemy import func, or_, select
from sqlalchemy.exc import SQLAlchemyError

from app.ai_photos import AIJob, AIUsage, CONSENT_VERSION, JobState, PROVIDERS, live_test_count, quota_lock, usage_day
from app.ai_providers import AIFailure, load_reference, make_provider, native_image, print_image, upload_copy
from app.ai_theme_prompts import MATERIAL_THEMES, NATIVE_DELIVERY_THEMES
from app.i18n import translate
from app.media import jpeg_dimensions, save_jpeg
from app.photos import OriginalPhoto, stored_asset_path
from app.sessions import BoothSession, State

log = logging.getLogger("uvicorn.error")


def active_owner(db, job, now):
    photo = db.get(OriginalPhoto, job.original_id)
    owner = db.get(BoothSession, photo.session_id)
    return owner.state == State.ACTIVE and owner.expires_at > now


def fail(job, code, state=JobState.FAILED):
    job.state, job.error_code, job.updated_at = state, code, datetime.now(UTC)
    job.detail = translate("ai.status." + code)


def claim(sessions):
    now = datetime.now(UTC)
    with sessions.begin() as db:
        while True:
            job = db.scalar(select(AIJob).where(AIJob.provider.in_(PROVIDERS), or_(
                AIJob.state == JobState.QUEUED,
                (AIJob.state == JobState.PROCESSING) & (AIJob.deadline_at <= now),
            )).order_by(AIJob.created_at).limit(1).with_for_update(skip_locked=True))
            if job is None:
                return None
            if not job.deadline_at or job.deadline_at <= now:
                # Never repeat an interrupted upload: it may already have incurred cost.
                fail(job, "timeout", JobState.INTERRUPTED)
                continue
            if job.consent_version != CONSENT_VERSION or not active_owner(db, job, now):
                fail(job, "canceled", JobState.CANCELED)
                continue
            job.state, job.updated_at = JobState.PROCESSING, now
            job.detail = translate("ai.status.processing")
            return job


def start_attempt(settings, sessions, job, calls_live=None):
    with sessions.begin() as db:
        current = db.get(AIJob, job.id, with_for_update=True)
        quota_lock(db)
        now = datetime.now(UTC)
        if current.state != JobState.PROCESSING or not active_owner(db, job, now):
            raise AIFailure("canceled")
        calls = db.scalar(select(func.count()).select_from(AIUsage).where(
            AIUsage.started_at >= usage_day(settings, now), AIUsage.is_test.is_(False),
            AIUsage.provider != "local-crowd")) or 0
        if job.provider != "local-crowd" and not job.is_test and calls >= settings.ai_max_generations_per_day:
            raise AIFailure("limit")
        if job.is_test and calls_live and live_test_count(db, settings, now) >= settings.developer_live_daily_cap:
            raise AIFailure("testLimit")
        usage = AIUsage(id=uuid4(), job_id=job.id, provider=job.provider if not job.is_test or calls_live or job.provider == "local-crowd" else "mock", model=job.model,
                        started_at=now, outcome="unknown", input_tokens=0, output_tokens=0, is_test=job.is_test)
        db.add(usage)
        return usage.id


def finish_attempt(sessions, usage_id, outcome, result=None):
    with sessions.begin() as db:
        usage = db.get(AIUsage, usage_id)
        usage.outcome = outcome
        if result:
            usage.input_tokens, usage.output_tokens = result.input_tokens, result.output_tokens


async def process(settings, sessions, job):
    code, jpeg, diagnostic, http_status = None, None, None, None
    print_jpeg = None
    try:
        with sessions() as db:
            path = stored_asset_path(settings.data_root, "originals", job.original_id, db=db)
        if path.stat().st_size > 32 * 1024 * 1024:
            raise AIFailure()
        source = await asyncio.to_thread(path.read_bytes)
        photo = source if job.provider == "local-crowd" else await asyncio.to_thread(upload_copy, source, settings.ai_input_max_edge)
        inputs = {}
        if job.reference_sha256:
            inputs["reference_images"] = (await asyncio.to_thread(load_reference, job.reference_sha256),)
        if job.template_id in MATERIAL_THEMES:
            inputs["complete_prompt"] = True
        if job.provider == "local-crowd":
            from app.crowd_provider import LocalCrowdProvider
            provider = LocalCrowdProvider()
        elif job.is_test:
            from app.developer_providers import test_provider
            provider = await asyncio.to_thread(test_provider, settings, job, photo)
        else:
            provider = make_provider(settings)
        if provider.name != job.provider or provider.sends_photo != job.sends_photo:
            raise AIFailure("unavailable")
        for attempt in range(settings.ai_max_attempts):
            remaining = (job.deadline_at - datetime.now(UTC)).total_seconds()
            if remaining <= 0:
                raise AIFailure("timeout")
            usage_id = start_attempt(settings, sessions, job, getattr(provider, "calls_live", None))
            try:
                result = await asyncio.wait_for(provider.generate(
                    photo, job.prompt, job.aspect_ratio, job.model, job.image_size, remaining,
                    **inputs), timeout=remaining)
            except asyncio.CancelledError:
                finish_attempt(sessions, usage_id, "unknown")
                raise
            except (AIFailure, TimeoutError) as exc:
                failure = exc if isinstance(exc, AIFailure) else AIFailure("timeout")
                log.warning("AI job %s provider error (code=%s, category=%s, http=%s).",
                            job.id, failure.code, failure.diagnostic or "unspecified", failure.http_status)
                finish_attempt(sessions, usage_id, failure.code)
                if not failure.retryable or attempt + 1 >= settings.ai_max_attempts:
                    raise failure
                await asyncio.sleep(min(2 ** attempt, max(0, remaining / 10)))
            else:
                finish_attempt(sessions, usage_id, "completed", result)
                if job.template_id in NATIVE_DELIVERY_THEMES:
                    jpeg = await asyncio.to_thread(native_image, result.image, job.aspect_ratio)
                    print_jpeg = await asyncio.to_thread(print_image, jpeg, job.aspect_ratio)
                else:
                    jpeg = await asyncio.to_thread(print_image, result.image, job.aspect_ratio)
                break
    except asyncio.CancelledError:
        code = "interrupted"
        raise
    except AIFailure as exc:
        code, diagnostic, http_status = exc.code, exc.diagnostic, exc.http_status
    except Exception as exc:
        code = "failed"
        log.warning("AI job %s failed (%s).", job.id, type(exc).__name__)
    finally:
        with sessions.begin() as db:
            current = db.get(AIJob, job.id, with_for_update=True)
            if current and current.state == JobState.PROCESSING and current.updated_at == job.updated_at:
                now = datetime.now(UTC)
                if not active_owner(db, job, now):
                    fail(current, "canceled", JobState.CANCELED)
                elif code:
                    fail(current, code, JobState.INTERRUPTED if code == "interrupted" else JobState.FAILED)
                    if diagnostic:
                        current.detail += f" [Gemini: {diagnostic}; HTTP {http_status or 'n/a'}]"
                elif now >= job.deadline_at:
                    fail(current, "timeout")
                elif jpeg:
                    try:
                        if print_jpeg is not None:
                            save_jpeg(settings.data_root, "ai-print", job.id, print_jpeg)
                        save_jpeg(settings.data_root, "ai-generated", job.id, jpeg)
                        current.width, current.height = jpeg_dimensions(jpeg)
                        current.byte_size = len(jpeg)
                        current.state, current.detail = JobState.COMPLETED, translate("ai.status.completed")
                        current.updated_at = now
                    except (OSError, ValueError):
                        fail(current, "failed")


@asynccontextmanager
async def ai_worker(settings, sessions, wake: Event):
    async def run():
        while True:
            try:
                wake.clear()
                job = await asyncio.to_thread(claim, sessions)
                if job:
                    await process(settings, sessions, job)
                    continue
            except SQLAlchemyError as exc:
                log.warning("Could not update the AI queue (%s).", type(exc).__name__)
            await asyncio.to_thread(wake.wait, 1)

    task = asyncio.create_task(run())
    try:
        yield
    finally:
        task.cancel()
        wake.set()
        with suppress(asyncio.CancelledError):
            await task
