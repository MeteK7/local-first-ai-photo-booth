"""Authenticated QR delivery controls; cloud maintenance is operator initiated."""

from datetime import UTC, datetime
from io import BytesIO
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Cookie, Depends, HTTPException, Query, Request, Response
from PIL import Image, ImageOps
from pydantic import BaseModel, Field, StrictBool
from sqlalchemy import func, select

from app.admin import require_admin
from app.delivery import CloudPhoto, DeliveryFailure, QRAudit, QRSettings
from app.i18n import Locale, LocalizedError
from app.photos import require_session, stored_file
from app.results import RESULT_AREAS
from app.sessions import BoothSession, State

router = APIRouter(tags=["QR delivery"])
ADMIN = "/api/admin/qr"


def admin_id(request: Request, booth_admin: str | None = Cookie(default=None)):
    with request.app.state.db() as db:
        return require_admin(db, booth_admin).id


class ModeRequest(BaseModel):
    mode: Literal["local", "google-drive"]
    allow_test_uploads: StrictBool | None = None


class AuthorizeRequest(BaseModel):
    locale: Locale = "en"


class ActionRequest(BaseModel):
    action: Literal["restrict", "delete", "refresh"]


class BatchRequest(ActionRequest):
    older_than_days: int = Field(default=1, ge=0, le=36500, strict=True)


class ConfirmRequest(BaseModel):
    confirmed: Literal[True]


@router.get("/api/sessions/current/photos/phone-links/settings")
def customer_settings(request: Request, booth_customer: str | None = Cookie(default=None)):
    with request.app.state.db() as db:
        session = require_session(db, booth_customer)
        mode = db.get(QRSettings, 1).mode
        allowed = not session.is_test or request.app.state.qr_delivery.allow_test_uploads
    return {"provider": mode, "test_uploads_allowed": allowed,
            "available": bool(request.app.state.download_base) if mode == "local" else allowed}


@router.get(ADMIN + "/settings")
def settings(request: Request, user_id: UUID = Depends(admin_id)):
    service = request.app.state.qr_delivery
    with service.sessions() as db:
        config = db.get(QRSettings, 1)
        pending = db.scalar(select(func.count()).select_from(CloudPhoto).join(BoothSession).where(
            BoothSession.state == State.CANCELED, CloudPhoto.deleted_at.is_(None)))
        return {"mode": config.mode, "changed_at": config.changed_at,
                "active_session": service.active(db), "allow_test_uploads": service.allow_test_uploads,
                "developer_enabled": service.developer.enabled, "pending_cancellations": pending,
                "connection": request.app.state.drive_connection.status()}


@router.put(ADMIN + "/settings")
def set_settings(body: ModeRequest, request: Request, user_id: UUID = Depends(admin_id)):
    request.app.state.qr_delivery.select_mode(body.mode, user_id, allow_test_uploads=body.allow_test_uploads)
    return settings(request, user_id)


@router.post(ADMIN + "/authorize")
def authorize(body: AuthorizeRequest, request: Request, user_id: UUID = Depends(admin_id)):
    service = request.app.state.qr_delivery
    with service.developer.lock, service.sessions() as db:
        if service.active(db):
            raise LocalizedError(409, "qr.activeSession")
        try:
            return request.app.state.drive_connection.authorize(body.locale)
        except DeliveryFailure as exc:
            raise LocalizedError(503, exc.key) from None


@router.post(ADMIN + "/connection/check")
def check_connection(request: Request, user_id: UUID = Depends(admin_id)):
    return request.app.state.drive_connection.check()


def local_path(request, row, db):
    try:
        return stored_file(request, RESULT_AREAS[row.kind], row.asset_id, db=db)
    except (HTTPException, OSError):
        return None


def photo_view(request, row, db):
    age = (datetime.now(UTC) - (row.uploaded_at or row.created_at)).days
    return {"id": row.id, "session_id": row.session_id, "kind": row.kind,
            "uploaded_at": row.uploaded_at, "created_at": row.created_at, "age_days": max(0, age),
            "byte_size": row.byte_size, "upload_status": row.upload_status,
            "cloud_state": row.cloud_state, "sharing_status": row.sharing_status,
            "desired_access": row.desired_access, "last_sync_at": row.last_sync_at,
            "restricted_at": row.restricted_at, "deleted_at": row.deleted_at,
            "outside_folder": row.outside_folder, "is_test": row.is_test,
            "local_exists": local_path(request, row, db) is not None, "last_error": row.last_error}


@router.get(ADMIN + "/photos")
def photos(request: Request, page: int = Query(default=1, ge=1), page_size: int = Query(default=20, ge=1, le=50),
           user_id: UUID = Depends(admin_id)):
    with request.app.state.db() as db:
        total = db.scalar(select(func.count()).select_from(CloudPhoto))
        rows = db.scalars(select(CloudPhoto).order_by(CloudPhoto.created_at.desc(), CloudPhoto.id)
                          .offset((page - 1) * page_size).limit(page_size))
        return {"items": [photo_view(request, row, db) for row in rows], "total": total,
                "page": page, "page_size": page_size}


@router.get(ADMIN + "/photos/{photo_id}/thumbnail")
def thumbnail(photo_id: UUID, request: Request, user_id: UUID = Depends(admin_id)):
    with request.app.state.db() as db:
        row = db.get(CloudPhoto, photo_id)
        path = local_path(request, row, db) if row else None
    if path is None:
        raise LocalizedError(404, "qr.localMissing")
    try:
        with Image.open(path) as source:
            image = ImageOps.exif_transpose(source)
            image.thumbnail((180, 180))
            output = BytesIO()
            image.convert("RGB").save(output, "JPEG", quality=75)
        return Response(output.getvalue(), media_type="image/jpeg", headers={"Cache-Control": "no-store"})
    except (OSError, ValueError):
        raise LocalizedError(404, "qr.localMissing") from None


@router.post(ADMIN + "/photos/{photo_id}/action")
def action(photo_id: UUID, body: ActionRequest, request: Request, user_id: UUID = Depends(admin_id)):
    request.app.state.qr_delivery.manage(photo_id, body.action)
    with request.app.state.db.begin() as db:
        db.add(QRAudit(at=datetime.now(UTC), user_id=user_id, action=body.action, value=str(photo_id)))
        return photo_view(request, db.get(CloudPhoto, photo_id), db)


@router.post(ADMIN + "/batches/preview")
def preview_batch(body: BatchRequest, request: Request, user_id: UUID = Depends(admin_id)):
    return request.app.state.qr_delivery.batch_preview(body.action, body.older_than_days, user_id)


@router.post(ADMIN + "/batches/{batch_id}/execute")
def execute_batch(batch_id: UUID, body: ConfirmRequest, request: Request, user_id: UUID = Depends(admin_id)):
    return request.app.state.qr_delivery.batch_step(batch_id, user_id)
