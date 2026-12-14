"""Durable latest outcomes for operations whose temporary records can disappear.

One row per session/operation, not an event stream. Existing asset/job records
remain the source of counts. A retry replaces an outcome without adding usage.
"""

from contextlib import contextmanager
from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, String
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base


class SessionOperation(Base):
    __tablename__ = "session_operations"
    __table_args__ = (
        CheckConstraint("operation IN ('photography', 'printing', 'qr', 'cloud')", name="session_operation_kind"),
        CheckConstraint("state IN ('pending', 'successful', 'failed')", name="session_operation_state"),
    )

    session_id: Mapped[UUID] = mapped_column(ForeignKey("booth_sessions.id"), primary_key=True)
    operation: Mapped[str] = mapped_column(String(16), primary_key=True)
    state: Mapped[str] = mapped_column(String(16))
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class SessionFinalImage(Base):
    """Explicit final selections/deliveries; eager Classic renders are not finals."""
    __tablename__ = "session_final_images"
    __table_args__ = (CheckConstraint("kind IN ('original', 'filmstrip', 'effect', 'creative')",
                                     name="session_final_image_kind"),)
    session_id: Mapped[UUID] = mapped_column(ForeignKey("booth_sessions.id"), primary_key=True)
    kind: Mapped[str] = mapped_column(String(16), primary_key=True)
    asset_id: Mapped[UUID] = mapped_column(primary_key=True)
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


def remember_final_image(db, session_id, kind, asset_id):
    db.execute(insert(SessionFinalImage).values(session_id=session_id, kind=kind, asset_id=asset_id,
                recorded_at=datetime.now(UTC)).on_conflict_do_nothing())


def remember_operation(sessions, session_id, operations, state, at):
    with sessions.begin() as db:
        for operation in operations:
            statement = insert(SessionOperation).values(
                session_id=session_id, operation=operation, state=state, occurred_at=at,
            )
            db.execute(statement.on_conflict_do_update(
                index_elements=[SessionOperation.session_id, SessionOperation.operation],
                set_={"state": state, "occurred_at": at},
                # A slow earlier request cannot overwrite a more recent attempt.
                where=SessionOperation.occurred_at <= at,
            ))


@contextmanager
def observe_operation(request, token, *operations):
    from app.photos import require_session

    with request.app.state.db() as db:
        session_id = require_session(db, token).id
    at = datetime.now(UTC)
    remember_operation(request.app.state.db, session_id, operations, "pending", at)
    try:
        yield
    except Exception:
        remember_operation(request.app.state.db, session_id, operations, "failed", at)
        raise
    else:
        remember_operation(request.app.state.db, session_id, operations, "successful", at)
