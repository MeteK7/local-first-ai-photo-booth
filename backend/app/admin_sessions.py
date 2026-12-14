"""Date-scoped customer reporting inside Administration's Recent Sessions."""

from collections import Counter
from datetime import UTC, date, datetime, time, timedelta
from math import ceil
from typing import Annotated, Literal
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Cookie, HTTPException, Query, Request
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import Integer, String, case, cast, func, or_, select

from app.admin import require_admin
from app.ai_photos import AIJob, AITemplate, PROVIDERS
from app.creative import CreativeResult
from app.delivery import CloudPhoto
from app.downloads import DownloadLink
from app.i18n import LocalizedError
from app.photos import Filmstrip, OriginalPhoto
from app.printing import PrintJob
from app.session_operations import SessionFinalImage, SessionOperation
from app.sessions import BoothSession, Experience

router = APIRouter(prefix="/api/admin/sessions", tags=["admin"])
Period = Literal["today", "yesterday", "last7", "last30", "month", "all", "custom"]
Status = Literal["all", "active", "completed", "canceled", "expired"]


class SessionFilters(BaseModel):
    period: Period = "today"
    from_date: date | None = None
    to_date: date | None = None
    q: str = Field(default="", max_length=36, pattern=r"^[0-9a-fA-F-]*$")
    status: Status = "all"
    experience: Literal["all", "single", "filmstrip"] = "all"
    page: int = Field(default=1, ge=1, le=1_000_000)
    page_size: int = Field(default=5, ge=5, le=50)

    @field_validator("page_size")
    @classmethod
    def supported_page_size(cls, value):
        if value not in (5, 10, 25, 50):
            raise ValueError("Unsupported page size")
        return value


def date_bounds(period: Period, timezone: str, now: datetime, start=None, end=None):
    zone = ZoneInfo(timezone)
    today = now.astimezone(zone).date()
    if period == "all":
        return None, None
    if period == "custom":
        if start is None or end is None or end < start or end == date.max:
            raise LocalizedError(422, "admin.sessions.invalidDates")
    elif period == "yesterday":
        start = end = today - timedelta(days=1)
    else:
        end = today
        start = {"today": today, "last7": today - timedelta(days=6),
                 "last30": today - timedelta(days=29), "month": today.replace(day=1)}[period]
    # Local calendar midnights, not 24-hour offsets: safe across DST changes.
    try:
        return (datetime.combine(start, time.min, zone).astimezone(UTC),
                datetime.combine(end + timedelta(days=1), time.min, zone).astimezone(UTC))
    except (OverflowError, ValueError):
        raise LocalizedError(422, "admin.sessions.invalidDates") from None


def derived_status(now):
    return case(((BoothSession.state == "active") & (BoothSession.expires_at <= now), "expired"),
                else_=BoothSession.state)


def theme_labels(db, sessions):
    """Batch metadata for just the requested page, never image files or previews."""
    ids = [s.id for s in sessions]
    if not ids:
        return {}
    ranked = select(OriginalPhoto.session_id, AIJob.id.label("job_id"),
        func.row_number().over(partition_by=OriginalPhoto.session_id,
                               order_by=(AIJob.created_at.desc(), AIJob.id.desc())).label("rank"))\
        .join(AIJob, AIJob.original_id == OriginalPhoto.id)\
        .where(OriginalPhoto.session_id.in_(ids), AIJob.is_test.is_(False), AIJob.provider.in_(PROVIDERS)).subquery()
    latest = {sid: (job, theme) for sid, job, theme in db.execute(
        select(ranked.c.session_id, AIJob, AITemplate).join(AIJob, AIJob.id == ranked.c.job_id)
        .join(AITemplate, AITemplate.id == AIJob.template_id).where(ranked.c.rank == 1))}
    selected_effects = {job.id: (job, theme) for job, theme in db.execute(
        select(AIJob, AITemplate).join(AITemplate, AITemplate.id == AIJob.template_id)
        .where(AIJob.id.in_([s.final_asset_id for s in sessions if s.final_asset_kind == "effect"]))
    )}
    selected_creative = {r.id: r.treatment for r in db.scalars(select(CreativeResult).where(
        CreativeResult.id.in_([s.final_asset_id for s in sessions if s.final_asset_kind == "creative"])))}
    labels = {}
    for session in sessions:
        if session.experience == "filmstrip":
            plan = session.capture_plan()
            parts = [{"key": f"studio.experience.{plan.experience}.name"}]
            template = getattr(plan, "template", None)
            if plan.experience == "new-year":
                parts.append({"key": f"studio.newYear.{template}.name"})
            elif plan.experience == "birthday":
                parts.append({"key": f"birthday.{template}"})
            elif plan.experience == "motion-study":
                parts.append({"key": f"studio.motion.{plan.layout}.name"})
            elif plan.experience == "mixed":
                parts.append({"key": "admin.sessions.comicHeroes"})
            labels[session.id] = {"parts": parts, "source": "template"}
        elif session.final_asset_kind == "creative" and session.final_asset_id in selected_creative:
            labels[session.id] = {"parts": [{"key": f"studio.treatment.{selected_creative[session.final_asset_id]}.name"}], "source": "selected"}
        elif session.final_asset_kind == "original":
            labels[session.id] = {"parts": [{"key": "common.original"}], "source": "selected"}
        else:
            chosen = selected_effects.get(session.final_asset_id) or latest.get(session.id)
            if chosen:
                job, theme = chosen
                labels[session.id] = {"parts": [{"en": theme.name, "tr": theme.name_tr or theme.name}],
                                      "year": job.year,
                                      "source": "selected" if session.final_asset_kind == "effect" else "requested"}
            else:
                labels[session.id] = {"parts": [], "source": "unavailable"}
    return labels


@router.get("")
def session_report(request: Request, filters: Annotated[SessionFilters, Query()],
                   booth_admin: str | None = Cookie(default=None)):
    now = datetime.now(UTC)
    timezone = request.app.state.settings.ai_timezone
    with request.app.state.db() as db:
        require_admin(db, booth_admin)
        start, end = date_bounds(filters.period, timezone, now, filters.from_date, filters.to_date)
        conditions = [BoothSession.is_test.is_(False)]
        if start is not None:
            conditions.extend([BoothSession.started_at >= start, BoothSession.started_at < end])
        period = select(BoothSession.id, BoothSession.state, BoothSession.experience,
                        BoothSession.started_at).where(*conditions).cte("period_sessions")
        total, completed = db.execute(select(func.count(), func.count().filter(period.c.state == "completed"))
                                      .select_from(period)).one()
        capture_counts = dict(db.execute(select(period.c.experience, func.count(OriginalPhoto.id))
            .select_from(period).join(OriginalPhoto, OriginalPhoto.session_id == period.c.id)
            .where(OriginalPhoto.source == "camera").group_by(period.c.experience)).all())
        single, multi = capture_counts.get("single", 0), capture_counts.get("filmstrip", 0)
        hour = cast(func.extract("hour", func.timezone(timezone, period.c.started_at)), Integer)
        counts = {int(h): n for h, n in db.execute(select(hour, func.count()).select_from(period).group_by(hour))}
        hourly = [{"hour": h, "sessions": counts.get(h, 0)} for h in range(24)]
        peak_count = max(counts.values(), default=0)
        table_conditions = list(conditions)
        if filters.status != "all":
            table_conditions.append(derived_status(now) == filters.status)
        if filters.experience != "all":
            table_conditions.append(BoothSession.experience == filters.experience)
        if filters.q:
            table_conditions.append(cast(BoothSession.id, String).ilike(f"%{filters.q}%"))
        matching = db.scalar(select(func.count()).select_from(BoothSession).where(*table_conditions))
        pages = max(1, ceil(matching / filters.page_size))
        page = min(filters.page, pages)
        rows = list(db.scalars(select(BoothSession).where(*table_conditions)
            .order_by(BoothSession.started_at.desc(), BoothSession.id.desc())
            .offset((page - 1) * filters.page_size).limit(filters.page_size)))
        ids = [s.id for s in rows]
        captures = dict(db.execute(select(OriginalPhoto.session_id, func.count()).where(
            OriginalPhoto.session_id.in_(ids), OriginalPhoto.source == "camera").group_by(OriginalPhoto.session_id)).all())
        labels = theme_labels(db, rows)
        return {
            "timezone": timezone, "updated_at": now, "from_date": start, "to_date_exclusive": end,
            "experiences": [e.value for e in Experience],
            "summary": {"sessions": total, "captures": single + multi, "single_captures": single,
                        "multi_captures": multi, "completed": completed,
                        "completion_rate": round(completed * 100 / total, 1) if total else None},
            "hourly": hourly,
            "peak_hours": [h for h, count in sorted(counts.items()) if count == peak_count] if peak_count else [],
            "peak_count": peak_count,
            "history": {"page": page, "page_size": filters.page_size, "pages": pages, "total": matching,
                "items": [{"id": s.id, "started_at": s.started_at, "experience": s.experience,
                    "theme": labels[s.id], "captures": captures.get(s.id, 0),
                    "status": "expired" if s.state == "active" and s.expires_at <= now else s.state} for s in rows]},
        }


def absent_outcome(session):
    return "not_requested" if session.reporting_version else "unavailable"


def grouped_outcome(states, success_states, successful="successful"):
    counts = Counter(states)
    groups = {"successful" if s in success_states else "pending" if s in {"queued", "processing", "submitting", "pending"}
              else "unknown" if s == "unknown" else "canceled" if s == "canceled" else "failed" for s in states}
    state = "mixed" if len(groups) > 1 else next(iter(groups))
    if state == "successful":
        state = successful
    return {"state": state, "counts": dict(counts)}


@router.get("/{session_id}")
def session_details(session_id: UUID, request: Request, booth_admin: str | None = Cookie(default=None)):
    now = datetime.now(UTC)
    with request.app.state.db() as db:
        require_admin(db, booth_admin)
        session = db.scalar(select(BoothSession).where(BoothSession.id == session_id, BoothSession.is_test.is_(False)))
        if session is None:
            raise HTTPException(404, "Session not found.")
        originals = list(db.scalars(select(OriginalPhoto).where(OriginalPhoto.session_id == session_id)))
        camera_captures = sum(p.source == "camera" for p in originals)
        original_ids = select(OriginalPhoto.id).where(OriginalPhoto.session_id == session_id)
        effect_ids = select(AIJob.id).where(AIJob.original_id.in_(original_ids))
        creative_ids = select(CreativeResult.id).where(CreativeResult.original_id.in_(original_ids))
        strip_ids = select(Filmstrip.id).where(Filmstrip.session_id == session_id)
        assets = lambda model: or_(model.original_id.in_(original_ids), model.filmstrip_id.in_(strip_ids),
                                   model.effect_id.in_(effect_ids), model.creative_id.in_(creative_ids))
        ai_jobs = list(db.scalars(select(AIJob).where(AIJob.original_id.in_(original_ids),
                                   AIJob.is_test.is_(False), AIJob.provider.in_(PROVIDERS))))
        prints = list(db.scalars(select(PrintJob).where(assets(PrintJob), PrintJob.is_test.is_(False))))
        links_exist = db.scalar(select(func.count()).select_from(DownloadLink).where(assets(DownloadLink))) > 0
        cloud = list(db.scalars(select(CloudPhoto).where(CloudPhoto.session_id == session_id, CloudPhoto.is_test.is_(False))))
        operations = {o.operation: o for o in db.scalars(select(SessionOperation).where(SessionOperation.session_id == session_id))}
        outcomes = {name: {"state": absent_outcome(session), "counts": {}} for name in ("photography", "ai", "printing", "qr", "cloud")}
        for name, op in operations.items():
            # An interrupted synchronous request is not proof it is still running.
            state = "unknown" if op.state == "pending" and (now - op.occurred_at > timedelta(minutes=5)
                                                           or session.state != "active" or session.expires_at <= now) else op.state
            outcomes[name] = {"state": state, "counts": {}}
        if camera_captures:
            latest_capture = max(p.captured_at for p in originals if p.source == "camera")
            op = operations.get("photography")
            if not op or op.occurred_at <= latest_capture:
                outcomes["photography"] = {"state": "successful", "counts": {}}
        if ai_jobs:
            outcomes["ai"] = grouped_outcome([j.state for j in ai_jobs], {"completed"})
        if prints:
            print_states = [j.state for j in prints]
            print_counts = dict(Counter(print_states))
            op = operations.get("printing")
            if op and op.state in {"failed", "pending"} and op.occurred_at > max(j.updated_at for j in prints):
                print_states.append(outcomes["printing"]["state"])
            outcomes["printing"] = grouped_outcome(print_states, {"submitted", "sent"}, "job_submitted")
            outcomes["printing"]["counts"] = print_counts
        elif outcomes["printing"]["state"] == "successful":
            outcomes["printing"]["state"] = "unknown"
        if links_exist or any(p.upload_status == "ready" and p.link for p in cloud):
            if "qr" not in operations:
                outcomes["qr"] = {"state": "link_created", "counts": {}}
        if outcomes["qr"]["state"] == "successful":
            outcomes["qr"]["state"] = "link_created"
        if cloud:
            states = ["successful" if p.uploaded_at else "failed" if p.last_error else
                      "pending" if session.state == "active" and session.expires_at > now
                      and now - (p.last_sync_at or p.created_at) < timedelta(minutes=5) else "unknown" for p in cloud]
            cloud_counts = dict(Counter(states))
            op = operations.get("cloud")
            latest = max(p.last_sync_at or p.uploaded_at or p.created_at for p in cloud)
            if op and op.state in {"failed", "pending"} and op.occurred_at > latest:
                states.append(outcomes["cloud"]["state"])
            outcomes["cloud"] = grouped_outcome(states, {"successful"})
            outcomes["cloud"]["counts"] = cloud_counts
        elif outcomes["cloud"]["state"] == "successful":
            outcomes["cloud"]["state"] = "unknown"
        finals = {("effect", j.id) for j in ai_jobs if j.state == "completed"}
        finals.update(("filmstrip", sid) for sid in db.scalars(strip_ids))
        finals.update(db.execute(select(SessionFinalImage.kind, SessionFinalImage.asset_id).where(
            SessionFinalImage.session_id == session_id)).all())
        # Older jobs/cloud records are positive evidence even when overall coverage is unknown.
        for job in prints:
            finals.update((kind, getattr(job, field)) for kind, field in
                (("original", "original_id"), ("filmstrip", "filmstrip_id"), ("effect", "effect_id"), ("creative", "creative_id"))
                if getattr(job, field) is not None)
        finals.update((p.kind, p.asset_id) for p in cloud if p.uploaded_at)
        if session.final_asset_id is not None:
            finals.add((session.final_asset_kind, session.final_asset_id))
        effective_end = session.ended_at or min(now, session.expires_at)
        return {
            "id": session.id, "started_at": session.started_at,
            "status": "expired" if session.state == "active" and session.expires_at <= now else session.state,
            "experience": session.experience, "theme": theme_labels(db, [session])[session.id],
            "duration_seconds": max(0, int((effective_end - session.started_at).total_seconds())),
            "duration_is_limit": session.state == "active" and session.expires_at <= now,
            "interface_locale": session.interface_locale,
            "captures": camera_captures,
            "retakes": max(0, camera_captures - (session.capture_plan().count if session.experience == "filmstrip" else 1)),
            "final_images": len(finals) if session.reporting_version else None,
            "known_final_images": len(finals), "outcomes": outcomes,
            "timezone": request.app.state.settings.ai_timezone,
        }
