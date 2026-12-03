"""Fail-closed application maintenance lease; Windows enforces the OS kiosk."""

import asyncio
import json
import logging
import os
from contextlib import asynccontextmanager, suppress
from datetime import UTC, datetime, timedelta
from threading import RLock

from fastapi import APIRouter, Cookie, HTTPException, Request, Response

from app.security import token_digest

router = APIRouter(prefix="/api/admin/kiosk", tags=["kiosk"])
log = logging.getLogger("uvicorn.error")


class KioskMode:
    """One local maintenance lease. No lease survives a backend restart.

    The digest is never sent to the frontend. Browser/InPrivate shutdown removes
    the session cookie. OS policies are deliberately never removed by this class.
    """

    def __init__(self, settings, clock=lambda: datetime.now(UTC)):
        self.settings, self.clock = settings, clock
        self.lock = RLock()
        self.digest = None
        self.deadline = None
        self.hard_deadline = None
        self.on_lock = lambda: None

    def audit(self, event, user_id=None, *, required=False):
        record = {"at": self.clock().isoformat(), "event": event,
                  "user_id": str(user_id) if user_id else None}
        try:
            path = self.settings.data_root / "kiosk-audit.jsonl"
            path.parent.mkdir(parents=True, exist_ok=True)
            with path.open("a", encoding="utf-8") as stream:
                stream.write(json.dumps(record) + "\n")
                stream.flush()
                os.fsync(stream.fileno())
        except OSError:
            log.error("Kiosk audit unavailable (event=%s).", event)
            if required:
                raise HTTPException(503, "Kiosk audit is unavailable. Maintenance access was not granted.") from None
        log.info("Kiosk authorization: %s", event)

    def grant(self, digest, user_id, expires_at):
        with self.lock:
            self.audit("unlock_success", user_id, required=True)
            self.digest = digest
            self.hard_deadline = expires_at
            self.deadline = min(expires_at, self.clock() + timedelta(minutes=self.settings.kiosk_admin_idle_minutes))

    def relock(self, reason):
        with self.lock:
            was_unlocked = self.digest is not None
            # Revoke first: cleanup or audit failures cannot preserve authorization.
            self.digest = self.deadline = self.hard_deadline = None
            if was_unlocked:
                self.audit(reason)
                self.on_lock()

    def refresh(self):
        with self.lock:
            if self.deadline and self.clock() >= self.deadline:
                self.relock("idle_relock")

    def permits(self, digest):
        if not self.settings.kiosk_enabled:
            return True
        with self.lock:
            self.refresh()
            return self.digest is not None and self.digest == digest

    def touch(self, digest):
        with self.lock:
            if not self.permits(digest):
                raise HTTPException(401, "Sign in to continue.")
            if self.digest == digest:
                self.deadline = min(self.hard_deadline, self.clock() + timedelta(minutes=self.settings.kiosk_admin_idle_minutes))


@router.get("/status")
def status(request: Request, booth_admin: str | None = Cookie(default=None)):
    from app.admin import get_login
    mode = request.app.state.kiosk
    with request.app.state.db() as db:
        login = get_login(db, booth_admin)
    return {"enabled": mode.settings.kiosk_enabled, "locked": login is None,
            "idle_minutes": mode.settings.kiosk_admin_idle_minutes,
            "expires_at": mode.deadline if login else None,
            "os_enforcement": "deployment_required"}


@router.post("/activity", status_code=204)
def activity(request: Request, booth_admin: str | None = Cookie(default=None)):
    from app.admin import require_admin
    with request.app.state.db() as db:
        require_admin(db, booth_admin)
    request.app.state.kiosk.touch(token_digest(booth_admin))


@router.post("/lock", status_code=204)
def lock(request: Request, response: Response, booth_admin: str | None = Cookie(default=None)):
    # Locking is safe without authentication and can never grant access.
    from app.admin import sign_out
    sign_out(request, response, booth_admin)


@asynccontextmanager
async def kiosk_timer(mode):
    async def run():
        while True:
            await asyncio.sleep(1)
            try:
                await asyncio.to_thread(mode.refresh)
            except Exception:
                log.exception("Kiosk relock cleanup failed; maintenance access remains revoked.")
    task = asyncio.create_task(run())
    try:
        yield
    finally:
        task.cancel()
        with suppress(asyncio.CancelledError):
            await task
