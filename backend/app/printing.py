"""Local print orders and the Windows spooler adapter."""

import asyncio
import json
import logging
import subprocess
import sys
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from enum import StrEnum
from pathlib import Path
from uuid import UUID, uuid4

from fastapi import APIRouter, Cookie, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field, StrictBool, computed_field
from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, String, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Mapped, mapped_column

from app.config import Settings
from app.db import Base
from app.i18n import LocalizedError, UiMessage, legacy_messages
from app.media import save_jpeg
from app.multi_photo import StripLayout
from app.photos import Filmstrip, require_session, stored_asset_path, stored_file
from app.printer_settings import printer_command, read_selection, selection_arguments
from app.results import RESULT_AREAS, PhotoResultKind, print_result_area, require_owned_result

router = APIRouter(prefix="/api/sessions/current/photos/print-jobs", tags=["printing"])
log = logging.getLogger("uvicorn.error")
SUBMISSION_TIMEOUT = 60
RECOVERY_DELAY = timedelta(seconds=2 * SUBMISSION_TIMEOUT)
QUEUED_DETAIL = "Waiting to send the print order."
UNCERTAIN_DETAIL = "Check the output tray or ask the booth operator to check the print queue."
MAX_PRINT_COPIES = 10


class PrintState(StrEnum):
    QUEUED = "queued"
    SUBMITTING = "submitting"
    SUBMITTED = "submitted"
    SENT = "sent"
    FAILED = "failed"
    UNKNOWN = "unknown"


class PrintJob(Base):
    __tablename__ = "print_jobs"
    __table_args__ = (
        CheckConstraint("num_nonnulls(original_id, filmstrip_id, effect_id, creative_id) = 1",
                        name="print_job_one_asset"),
        CheckConstraint("state IN ('queued', 'submitting', 'submitted', 'sent', 'failed', 'unknown')",
                        name="print_job_state"),
        CheckConstraint(f"copies BETWEEN 1 AND {MAX_PRINT_COPIES}", name="print_job_copy_count"),
        Index("ix_print_jobs_state_updated_at", "state", "updated_at"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True)
    original_id: Mapped[UUID | None] = mapped_column(ForeignKey("original_photos.id"), index=True)
    filmstrip_id: Mapped[UUID | None] = mapped_column(ForeignKey("filmstrips.id"), index=True)
    effect_id: Mapped[UUID | None] = mapped_column(ForeignKey("ai_jobs.id"), index=True)
    creative_id: Mapped[UUID | None] = mapped_column(ForeignKey("creative_results.id"), index=True)
    after_job_id: Mapped[UUID | None] = mapped_column(ForeignKey("print_jobs.id"), unique=True)
    copies: Mapped[int] = mapped_column(server_default="1")
    printer: Mapped[str]
    state: Mapped[str] = mapped_column(String(16))
    detail: Mapped[str]
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    is_test: Mapped[bool] = mapped_column(server_default="false")
    test_boot_id: Mapped[str | None] = mapped_column(String(36))


class PrintRequest(BaseModel):
    asset_id: UUID
    kind: PhotoResultKind
    copies: int = Field(default=1, strict=True, ge=1, le=MAX_PRINT_COPIES)
    after_job_id: UUID | None = None
    confirmed_uncertain: StrictBool = False


class PrintView(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    copies: int
    state: PrintState
    detail: str

    @computed_field
    @property
    def messages(self) -> list[UiMessage]:
        return legacy_messages(self.detail, f"messages.print.{self.state}")


@dataclass(frozen=True)
class SpoolResult:
    state: PrintState
    detail: str


def printer_configured(settings: Settings) -> bool:
    return bool(settings.printer_name) and sys.platform == "win32"


def result_job(db, asset_id: UUID, kind: PhotoResultKind) -> PrintJob | None:
    column = {
        "original": PrintJob.original_id, "filmstrip": PrintJob.filmstrip_id,
        "effect": PrintJob.effect_id, "creative": PrintJob.creative_id,
    }[kind]
    return db.scalar(select(PrintJob).where(column == asset_id).order_by(PrintJob.created_at.desc(), PrintJob.id.desc()).limit(1))


@router.get("", response_model=PrintView | None)
def print_status(asset_id: UUID, kind: PhotoResultKind, request: Request,
                 booth_customer: str | None = Cookie(default=None)):
    with request.app.state.db() as db:
        session = require_session(db, booth_customer)
        require_owned_result(db, session.id, asset_id, kind)
        return result_job(db, asset_id, kind)


@router.post("", response_model=PrintView, status_code=202)
def request_print(body: PrintRequest, request: Request, response: Response,
                  booth_customer: str | None = Cookie(default=None)):
    from app.session_operations import observe_operation
    with observe_operation(request, booth_customer, "printing"):
        return create_print_order(body, request, response, booth_customer)


def create_print_order(body, request, response, booth_customer):
    settings = request.app.state.settings
    with request.app.state.db.begin() as db:
        session = require_session(db, booth_customer, lock=True)
        asset = require_owned_result(db, session.id, body.asset_id, body.kind)
        job = result_job(db, asset, body.kind)
        if body.after_job_id is not None:
            if job is None:
                raise LocalizedError(409, "messages.printOrderChanged")
            if job.id != body.after_job_id:
                # A repeated or stale confirmation cannot create a second order.
                response.status_code = 200
                return job
            if job.state != PrintState.SENT and not (job.state == PrintState.UNKNOWN and body.confirmed_uncertain):
                raise LocalizedError(409, "messages.printOrderChanged")
            job = None
        elif job is not None and job.state != PrintState.FAILED:
            response.status_code = 200
            return job
        from app.developer import FILE_PRINTER
        file_print = session.is_test and not (session.test_config or {}).get("real_printing", False)
        if not file_print and not printer_configured(settings):
            raise HTTPException(503, "Printing is unavailable on this booth.")
        stored_file(request, RESULT_AREAS[body.kind], asset, db=db)
        now = datetime.now(UTC)
        if job is None:
            job = PrintJob(
                id=uuid4(), created_at=now, copies=body.copies, after_job_id=body.after_job_id,
                original_id=asset if body.kind == "original" else None,
                filmstrip_id=asset if body.kind == "filmstrip" else None,
                effect_id=asset if body.kind == "effect" else None,
                creative_id=asset if body.kind == "creative" else None,
            )
            db.add(job)
        job.printer = FILE_PRINTER if file_print else settings.printer_name
        job.is_test = session.is_test
        job.test_boot_id = (session.test_config or {}).get("boot_id")
        job.state, job.detail, job.updated_at = PrintState.QUEUED, QUEUED_DETAIL, now
        from app.session_operations import remember_final_image
        remember_final_image(db, session.id, body.kind, asset)
        return job


def windows_job(job: PrintJob, image: Path | None, layout: str = "Photo", settings: Settings | None = None) -> SpoolResult:
    command = printer_command("Submit" if image is not None else "Status", job.printer)
    command.extend(["-Document", f"Photo Booth {job.id}"])
    if image is not None:
        command.extend(["-Layout", layout, "-ImagePath", str(image), "-Copies", str(job.copies)])
        if settings is not None:
            try:
                command.extend(selection_arguments(settings, read_selection(settings)))
            except (OSError, ValueError, KeyError, TypeError):
                return SpoolResult(PrintState.FAILED, "Windows could not prepare the selected print settings. Check Printer Settings.")
    try:
        result = subprocess.run(command, capture_output=True, encoding="utf-8", timeout=SUBMISSION_TIMEOUT if image else 8,
                                creationflags=subprocess.CREATE_NO_WINDOW, check=True)
        report = json.loads(result.stdout)
        state = PrintState(report["state"])
        detail = report["detail"]
        if image is not None and state in {PrintState.UNKNOWN, PrintState.FAILED} and result.stderr.strip():
            log.warning("Print job %s Windows adapter reported %s (%s).", job.id, state, result.stderr.strip()[:200])
        if not isinstance(detail, str) or state not in {
            PrintState.SUBMITTED, PrintState.SENT, PrintState.FAILED, PrintState.UNKNOWN,
        }:
            raise ValueError("Invalid spooler response")
        return SpoolResult(state, detail)
    except (OSError, subprocess.SubprocessError, ValueError, KeyError, TypeError) as exc:
        log.warning("Print job %s Windows call failed (%s).", job.id, type(exc).__name__)
        if image is not None:
            return SpoolResult(PrintState.UNKNOWN, UNCERTAIN_DETAIL)
        return SpoolResult(PrintState.SUBMITTED, "Waiting for Windows to report the print status.")


def next_job(sessions, file_only=False) -> tuple[PrintJob, str] | None:
    now = datetime.now(UTC)
    with sessions.begin() as db:
        row = db.execute(
            select(PrintJob, Filmstrip.layout).outerjoin(Filmstrip, Filmstrip.id == PrintJob.filmstrip_id).where(
                (PrintJob.state.in_((PrintState.QUEUED, PrintState.SUBMITTED))) |
                ((PrintJob.state == PrintState.SUBMITTING) & (PrintJob.updated_at < now - RECOVERY_DELAY))
            ).where((PrintJob.printer == "__developer_file__") | PrintJob.is_test if file_only else True)
            .order_by(PrintJob.updated_at).limit(1).with_for_update(of=PrintJob, skip_locked=True)
        ).first()
        if row is None:
            return None
        job, strip_layout = row
        if job.state == PrintState.QUEUED:
            job.state, job.detail = PrintState.SUBMITTING, "Sending to the printer…"
            job.updated_at = now
        elif job.state == PrintState.SUBMITTING:
            # The prior worker may have printed before it could record the Windows result.
            job.state, job.detail, job.updated_at = PrintState.UNKNOWN, UNCERTAIN_DETAIL, now
        layout = "Photo"
        if job.filmstrip_id:
            layout = {StripLayout.HORIZONTAL: "HorizontalStrip", StripLayout.GRID: "Photo"}.get(
                strip_layout, "Filmstrip",
            )
        return job, layout


def process_print_queue(settings: Settings, sessions, runtime=None) -> None:
    from app.developer import FILE_PRINTER
    claimed = next_job(sessions, file_only=not printer_configured(settings))
    if claimed is None:
        return
    job, layout = claimed
    if job.state == PrintState.UNKNOWN:
        return
    file_print = job.is_test and (job.printer == FILE_PRINTER or not (
        runtime and runtime.enabled and runtime.real_printing and job.test_boot_id == runtime.boot_id))
    if file_print:
        if job.creative_id:
            kind, asset = "creative", job.creative_id
        elif job.effect_id:
            kind, asset = "effect", job.effect_id
        elif job.filmstrip_id:
            kind, asset = "filmstrip", job.filmstrip_id
        else:
            kind, asset = "original", job.original_id
        try:
            with sessions() as db:
                source = stored_asset_path(settings.data_root, print_result_area(db, kind, asset), asset, db=db)
            save_jpeg(settings.data_root, "test-prints", job.id, source.read_bytes())
            result = SpoolResult(PrintState.SENT, "Test print saved to a local JPEG file.")
        except (OSError, ValueError):
            result = SpoolResult(PrintState.FAILED, "The saved image is unavailable for printing.")
    elif job.state == PrintState.SUBMITTED:
        result = windows_job(job, None)
    elif job.printer != settings.printer_name:
        result = SpoolResult(PrintState.FAILED, "The configured printer changed. Check it and try again.")
    else:
        if job.creative_id:
            kind, asset = "creative", job.creative_id
        elif job.effect_id:
            kind, asset = "effect", job.effect_id
        elif job.filmstrip_id:
            kind, asset = "filmstrip", job.filmstrip_id
        else:
            kind, asset = "original", job.original_id
        try:
            with sessions() as db:
                image = stored_asset_path(settings.data_root, print_result_area(db, kind, asset), asset, db=db)
            if not image.is_file():
                raise FileNotFoundError
        except (OSError, ValueError):
            result = SpoolResult(PrintState.FAILED, "The saved image is unavailable for printing.")
        else:
            result = windows_job(job, image, layout, settings)
    with sessions.begin() as db:
        current = db.get(PrintJob, job.id, with_for_update=True)
        if current is not None and current.state == job.state and current.updated_at == job.updated_at:
            current.state, current.detail, current.updated_at = result.state, result.detail, datetime.now(UTC)


@asynccontextmanager
async def print_worker(settings: Settings, sessions, runtime=None):
    stopped = asyncio.Event()

    async def run():
        while not stopped.is_set():
            try:
                await asyncio.to_thread(process_print_queue, settings, sessions, runtime)
            except SQLAlchemyError as exc:
                log.warning("Could not update the local print queue (%s).", type(exc).__name__)
            try:
                await asyncio.wait_for(stopped.wait(), timeout=2)
            except TimeoutError:
                pass

    task = asyncio.create_task(run())
    try:
        yield
    finally:
        stopped.set()
        await task
