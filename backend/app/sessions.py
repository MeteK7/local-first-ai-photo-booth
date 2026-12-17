from datetime import UTC, datetime, timedelta
from enum import StrEnum
from typing import Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Cookie, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, TypeAdapter, model_validator
from sqlalchemy import CheckConstraint, DateTime, Index, String, select, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.creative_sequences import creative_boxes
from app.db import Base
from app.filmstrip import dimensions, frame_boxes
from app.i18n import DEFAULT_LOCALE, Locale, translate
from app.i18n import LocalizedError
from app.motion_study import MOTION_DESIGNS, motion_preview
from app.multi_photo import (
    BirthdayPlan, DEFAULT_PLAN, LEGACY_STRIP_FILENAME, MAX_FRAMES, MIN_FRAMES, BetweenFramesPlan, CaptureDirections, CapturePlan,
    MixedPlan, MiniScenePlan, MotionStudyLayout, MotionStudyPlan, NewYearPlan, NewYearTemplate, SignatureStripPlan,
    StripLayout, TimeSculpturePlan, capture_directions,
)
from app.birthday import TEMPLATES as BIRTHDAY_TEMPLATES
from app.new_year_multi import new_year_preview, preview_size, print_size as new_year_print_size
from app.security import issue_token, token_digest

router = APIRouter(prefix="/api/sessions", tags=["sessions"])
COOKIE = "booth_customer"
LIFETIME = timedelta(minutes=30)
PLAN_ADAPTER = TypeAdapter(CapturePlan)


class State(StrEnum):
    ACTIVE = "active"
    COMPLETED = "completed"
    CANCELED = "canceled"


class Experience(StrEnum):
    SINGLE = "single"
    FILMSTRIP = "filmstrip"


class BoothSession(Base):
    __tablename__ = "booth_sessions"
    __table_args__ = (
        CheckConstraint("state IN ('active', 'completed', 'canceled')", name="session_state"),
        CheckConstraint("(state = 'active') = (ended_at IS NULL)", name="session_end"),
        CheckConstraint("experience IN ('single', 'filmstrip')", name="session_experience"),
        CheckConstraint("multi_photo_plan IS NULL OR experience = 'filmstrip'", name="session_multi_photo_plan"),
        Index("ix_customer_sessions_started_id", "started_at", "id", postgresql_where=text("is_test = false")),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    access_digest: Mapped[str] = mapped_column(String(64), unique=True)
    state: Mapped[str] = mapped_column(String(12))
    experience: Mapped[str] = mapped_column(String(12), server_default="single")
    multi_photo_plan: Mapped[dict | None] = mapped_column(JSONB(none_as_null=True))
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    is_test: Mapped[bool] = mapped_column(server_default="false")
    test_config: Mapped[dict | None] = mapped_column(JSONB(none_as_null=True))
    # Null on older rows: absence of historical activity must not imply zero.
    reporting_version: Mapped[int | None]
    interface_locale: Mapped[str | None] = mapped_column(String(2))
    final_asset_id: Mapped[UUID | None]
    final_asset_kind: Mapped[str | None] = mapped_column(String(16))

    def capture_plan(self) -> CapturePlan:
        return DEFAULT_PLAN if self.multi_photo_plan is None else PLAN_ADAPTER.validate_python(self.multi_photo_plan)

    @property
    def studio_directions(self) -> CaptureDirections | None:
        return capture_directions(self.capture_plan()) if self.experience == Experience.FILMSTRIP else None

    @property
    def composition_filename(self) -> str:
        return LEGACY_STRIP_FILENAME if self.multi_photo_plan is None else f"{self.capture_plan().experience}.jpg"

    def finish(self, target: State, now: datetime) -> None:
        if self.state != State.ACTIVE or target not in (State.COMPLETED, State.CANCELED):
            raise ValueError("Invalid session transition")
        self.state = target
        self.ended_at = now


class SessionView(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    state: State
    experience: Experience
    multi_photo_plan: CapturePlan | None
    studio_directions: CaptureDirections | None
    started_at: datetime
    expires_at: datetime
    ended_at: datetime | None
    is_test: bool = False
    cloud_deletion_pending: bool = False
    qr_provider: str = "local"


class FinishRequest(BaseModel):
    state: State
    locale: Locale | None = None
    final_asset_id: UUID | None = None
    final_asset_kind: Literal["original", "filmstrip", "effect", "creative"] | None = None

    @model_validator(mode="after")
    def paired_asset(self):
        if (self.final_asset_id is None) != (self.final_asset_kind is None):
            raise ValueError("A final image needs both an ID and a kind")
        return self


class StartRequest(BaseModel):
    experience: Experience = Experience.SINGLE
    multi_photo_plan: CapturePlan | None = None
    locale: Locale | None = None

    @model_validator(mode="after")
    def validate_experience(self):
        if self.multi_photo_plan is not None and self.experience != Experience.FILMSTRIP:
            raise ValueError("A capture plan requires a Multi-Photo Studio session.")
        return self


def active_session(db, token: str | None, now: datetime, *, lock: bool = False):
    if not token:
        return None
    query = select(BoothSession).where(
        BoothSession.access_digest == token_digest(token),
        BoothSession.state == State.ACTIVE,
        BoothSession.expires_at > now,
    )
    return db.scalar(query.with_for_update() if lock else query)


@router.get("/current", response_model=SessionView | None)
def current(request: Request, booth_customer: str | None = Cookie(default=None)):
    with request.app.state.db() as db:
        session = active_session(db, booth_customer, datetime.now(UTC))
        if session is not None:
            session.qr_provider = request.app.state.qr_delivery.mode(db)
        return session


@router.get("/multi-photo-studio")
def multi_photo_studio(request: Request):
    grid_width, grid_height = dimensions(StripLayout.GRID)
    creative = [
        (BetweenFramesPlan(experience="between-frames"), (2, 3)),
        (MotionStudyPlan(experience="motion-study", layout=MotionStudyLayout.ASCENDING_CUT), MotionStudyLayout.ASCENDING_CUT.counts),
        (MiniScenePlan(experience="mini-scene"), (4,)),
    ]
    if request.app.state.settings.time_sculpture_enabled:
        creative.append((TimeSculpturePlan(experience="time-sculpture"), (4,)))
    return {
        "default_plan": DEFAULT_PLAN,
        "counts": list(range(MIN_FRAMES, MAX_FRAMES + 1)),
        "birthday": [{"id": t, "default_plan": BirthdayPlan(template=t), "preview": f"/api/sessions/multi-photo-studio/birthday/{t}/preview"} for t in BIRTHDAY_TEMPLATES],
        "mixed": [{"id": "comic-heroes", "default_plan": MixedPlan(), "preview": "/api/sessions/multi-photo-studio/mixed/comic-heroes/preview", "preview_width": 480, "preview_height": 720, "size": "4 × 6 in"}],
        "new_year": [
            {"id": template, "default_plan": NewYearPlan(template=template, count=template.count),
             "preview": f"/api/sessions/multi-photo-studio/new-year/{template}/preview?v=10",
             "size": "6 × 4 in" if new_year_print_size(template)[0] > new_year_print_size(template)[1] else "4 × 6 in",
             "preview_width": preview_size(template)[0], "preview_height": preview_size(template)[1]}
            for template in NewYearTemplate
        ],
        "motion_layouts": [
            {"id": layout, "name": design.name, "description": design.description, "counts": layout.counts,
             "previews": {count: f"/api/sessions/multi-photo-studio/motion-study/{layout}/{count}/preview?v=10"
                          for count in layout.counts}}
            for layout, design in MOTION_DESIGNS.items()
        ],
        "layouts": [
            {
                "id": layout,
                "name": translate(f"studio.layout.{layout}"),
                "size": size,
                "width": dimensions(layout)[0],
                "height": dimensions(layout)[1],
                "frames": {
                    count: frame_boxes(SignatureStripPlan(count=count, layout=layout))
                    for count in range(MIN_FRAMES, MAX_FRAMES + 1)
                },
            }
            for layout, size in (
                (StripLayout.VERTICAL, "2 × 6 in"),
                (StripLayout.HORIZONTAL, "6 × 2 in"),
                (StripLayout.GRID, "6 × 4 in"),
            )
        ],
        "creative": [
            {
                "default_plan": plan,
                "name": capture_directions(plan).title,
                "description": translate(f"studio.experience.{plan.experience}.description"),
                "counts": counts,
                "composition": {
                    "size": "6 × 4 in", "width": grid_width, "height": grid_height,
                    "frames": {count: creative_boxes(plan.model_copy(update={"count": count})) for count in counts},
                },
            }
            for plan, counts in creative
        ],
    }


@router.get("/multi-photo-studio/motion-study/{layout}/{count}/preview")
def preview_motion_layout(layout: MotionStudyLayout, count: int, locale: Locale = DEFAULT_LOCALE):
    if count not in layout.counts:
        raise HTTPException(404, "This layout has no preview for that number of photos.")
    return Response(content=motion_preview(layout, count, locale), media_type="image/jpeg",
                    headers={"Content-Language": locale})


@router.get("/multi-photo-studio/new-year/{template}/preview")
def preview_new_year(template: NewYearTemplate):
    return Response(content=new_year_preview(template), media_type="image/jpeg")


@router.post("", response_model=SessionView, status_code=201)
def start(request: Request, response: Response, body: StartRequest | None = None,
          booth_customer: str | None = Cookie(default=None)):
    now = datetime.now(UTC)
    runtime = request.app.state.developer
    with runtime.lock, request.app.state.db.begin() as db:
        runtime.refresh()
        existing = active_session(db, booth_customer, now, lock=True)
        if existing:
            response.status_code = 200
            existing.qr_provider = request.app.state.qr_delivery.mode(db)
            return existing
        if runtime.enabled and runtime.clock() >= runtime.expires_at:
            raise LocalizedError(409, "developer.activeSession")
        test_config = runtime.snapshot()
        token = issue_token()
        plan = body.multi_photo_plan if body else None
        if isinstance(plan, TimeSculpturePlan) and not request.app.state.settings.time_sculpture_enabled:
            raise HTTPException(409, "Time Sculpture needs a configured, fixed-camera setup.")
        session = BoothSession(
            access_digest=token_digest(token), state=State.ACTIVE, started_at=now,
            expires_at=now + LIFETIME,
            experience=body.experience if body is not None else Experience.SINGLE,
            multi_photo_plan=plan.model_dump(mode="json") if plan is not None else None,
            is_test=test_config is not None, test_config=test_config,
            reporting_version=1, interface_locale=body.locale if body else None,
        )
        db.add(session)
        db.flush()
        session.qr_provider = request.app.state.qr_delivery.mode(db)
        response.set_cookie(
            COOKIE, token, httponly=True, samesite="strict", path="/api/sessions",
            max_age=int(LIFETIME.total_seconds()),
        )
        result = session
    return result


@router.post("/current/finish", response_model=SessionView)
def finish(body: FinishRequest, request: Request, response: Response,
           booth_customer: str | None = Cookie(default=None)):
    if body.state not in (State.COMPLETED, State.CANCELED):
        raise HTTPException(422, "Choose a terminal session state.")
    now = datetime.now(UTC)
    with request.app.state.db.begin() as db:
        session = active_session(db, booth_customer, now, lock=True)
        if session is None:
            raise HTTPException(404, "There is no active session.")
        if body.final_asset_id is not None:
            from app.results import require_owned_result
            require_owned_result(db, session.id, body.final_asset_id, body.final_asset_kind)
            from app.session_operations import remember_final_image
            remember_final_image(db, session.id, body.final_asset_kind, body.final_asset_id)
            session.final_asset_id, session.final_asset_kind = body.final_asset_id, body.final_asset_kind
        if body.locale is not None:
            session.interface_locale = body.locale
        session.finish(body.state, now)
        if body.state == State.CANCELED:
            session.cloud_deletion_pending = request.app.state.qr_delivery.queue_cancellation(db, session.id)
        response.delete_cookie(COOKIE, path="/api/sessions", httponly=True, samesite="strict")
        result = session
    request.app.state.developer.refresh()
    if body.state == State.CANCELED:
        request.app.state.qr_delivery.wake.set()
    return result


@router.get("/multi-photo-studio/birthday/{template}/preview")
def birthday_sample(template: str, name: str = ""):
    from app.birthday import sample
    try:
        plan = BirthdayPlan(template=template, name=name)
    except ValueError:
        raise HTTPException(422, "Invalid birthday personalization") from None
    return Response(sample(plan), media_type="image/jpeg", headers={"Cache-Control":"no-store"})


@router.get("/multi-photo-studio/mixed/{template}/preview")
def preview_mixed(template: str):
    if template != "comic-heroes":
        raise HTTPException(404, "This Mixed template is unavailable.")
    from app.mixed_multi import mixed_preview
    return Response(mixed_preview(), media_type="image/jpeg")
