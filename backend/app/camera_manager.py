"""Persistent selection and fallback over the existing isolated camera workers."""

import logging
from contextlib import suppress
from pathlib import Path
from threading import Event, Lock, Thread
from time import monotonic
from uuid import UUID, uuid4

from pydantic import BaseModel, ValidationError

from app.camera import Camera, CameraDetails, CameraFailure, CameraMode, CameraStatus

log = logging.getLogger("uvicorn.error")
MODELS = {"nikon": "Nikon D5600", "logitech": "Logitech HD Webcam C270"}


class CameraSelection(BaseModel):
    mode: CameraMode


class CameraManager:
    def __init__(self, enabled: bool, data_root: Path, ffmpeg_path="ffmpeg", *,
                 logitech_device: str | None = None):
        self.devices = {kind: Camera(enabled, kind, ffmpeg_path, logitech_device=logitech_device)
                        for kind in MODELS}
        self.enabled = all(device.enabled for device in self.devices.values())
        self.settings_path = data_root / "camera-settings.json"
        try:
            self.mode = CameraSelection.model_validate_json(self.settings_path.read_text(encoding="utf-8")).mode
        except FileNotFoundError:
            self.mode = "auto"
        except (OSError, ValidationError):
            log.warning("Cannot read camera settings; using Auto mode.")
            self.mode = "auto"
        self.lock = Lock()
        self.active = None
        self.last = CameraStatus(state="unavailable")
        self.retry_at = 0.0
        self.recovered = None
        self.stopped = Event()
        self.monitor = None
        self.generation = 0
        self.owner = None
        self.owner_until = 0.0
        self.busy_since = None

    def start(self):
        if self.enabled and self.monitor is None:
            self.monitor = Thread(target=self._monitor, daemon=True, name="camera-recovery")
            self.monitor.start()

    def _monitor(self):
        while not self.stopped.wait(1):
            self._recover_primary()

    def _recover_primary(self):
        # Only the inactive Nikon worker is probed. Its timeout cannot hold up
        # Logitech frames, and promotion happens between foreground operations.
        if (self.mode != "auto" or self.active == "nikon" or not self.retry_at
                or monotonic() < self.retry_at or self.recovered is not None):
            return
        generation = self.generation
        self.retry_at = monotonic() + 5
        try:
            status = self.devices["nikon"].probe()
        except CameraFailure:
            return
        if status.state == "ready" and self.lock.acquire(blocking=False):
            try:
                if self.mode == "auto" and generation == self.generation and self.active != "nikon":
                    self.recovered = status
            finally:
                self.lock.release()

    def _decorate(self, status):
        return status.model_copy(update={"mode": self.mode, "active_camera": self.active})

    def status(self) -> CameraStatus:
        try:
            return self._request("status")
        except CameraFailure as error:
            if error.status == 409:
                return self._decorate(self.last.model_copy(update={"state": "busy", "detail": str(error)}))
            return self._decorate(self.last)

    def details(self) -> CameraDetails:
        return self._request("details")

    def frame(self, session_id: UUID) -> bytes:
        return self._request("frame", session_id)

    def capture(self, session_id: UUID) -> bytes:
        return self._request("capture", session_id)

    def _request(self, operation, owner=None):
        if not self.lock.acquire(blocking=False):
            raise CameraFailure("The camera is busy. Try again in a moment.", 409)
        try:
            if owner is not None:
                if self.owner is not None and self.owner != owner and monotonic() < self.owner_until:
                    raise CameraFailure("Another booth session is using the camera.", 409)
                self.owner, self.owner_until = owner, monotonic() + 4
            if not self.enabled:
                self.active = None
                self.last = CameraStatus(state="unavailable", detail="Camera unavailable.")
                raise CameraFailure(self.last.detail)
            if self.mode != "auto":
                candidates = [self.mode]
            elif self.recovered is None and (self.active == "logitech" or self.retry_at):
                candidates = ["logitech"]
            else:
                candidates = ["nikon", "logitech"]
            failure = CameraFailure("Camera unavailable.")
            for kind in candidates:
                try:
                    adapter = self.devices[kind]
                    result = getattr(adapter, operation)(owner) if owner is not None else getattr(adapter, operation)()
                    status = result.status if isinstance(result, CameraDetails) else result
                    if not isinstance(status, CameraStatus):
                        status = CameraStatus(state="ready", model=MODELS[kind], live_view=True, capture=True)
                    self.last = status
                    if kind == "nikon" and self.mode == "auto" and status.state == "busy":
                        if self.busy_since is None:
                            self.busy_since = monotonic()
                        elif monotonic() - self.busy_since >= 10:
                            raise CameraFailure("The camera stayed busy. Check its display and retry.", 504)
                    elif kind == "nikon":
                        self.busy_since = None
                    if status.state not in {"ready", "busy"}:
                        raise CameraFailure(status.detail or "Camera unavailable.")
                    self.active = kind
                    if kind == "nikon":
                        self.retry_at = 0.0
                        self.recovered = None
                    if isinstance(result, CameraStatus):
                        return self._decorate(result)
                    if isinstance(result, CameraDetails):
                        result.status = self._decorate(result.status)
                    if owner is not None:
                        self.owner_until = monotonic() + 4
                    return result
                except CameraFailure as error:
                    failure = error
                    if error.status == 409:
                        raise  # Never bypass ownership or a normal capture already in progress.
                    if kind == "nikon":
                        self.retry_at = monotonic() + 5
                        self.recovered = None
                    self.active = None
                    if self.last.state in {"ready", "busy"} or self.last.model != MODELS[kind]:
                        self.last = CameraStatus(state="unavailable", model=MODELS[kind], detail=str(error))
            if operation in {"status", "details"}:
                status = self._decorate(self.last)
                return CameraDetails(status=status) if operation == "details" else status
            raise failure
        finally:
            self.lock.release()

    def set_mode(self, mode: CameraMode) -> CameraStatus:
        selection = CameraSelection(mode=mode)
        if not self.lock.acquire(blocking=False):
            raise CameraFailure("The camera is busy. Try again in a moment.", 409)
        temporary = self.settings_path.with_name(f".camera-settings-{uuid4().hex}.tmp")
        try:
            try:
                self.settings_path.parent.mkdir(parents=True, exist_ok=True)
                temporary.write_text(selection.model_dump_json() + "\n", encoding="utf-8")
                temporary.replace(self.settings_path)
            except OSError:
                raise CameraFailure("Camera settings could not be saved. Check local storage.", 503) from None
            self.generation += 1
            self.mode, self.active, self.recovered = selection.mode, None, None
            self.retry_at = 0.0
            self.busy_since = None
            for device in self.devices.values():
                device.close()
            self.last = CameraStatus(state="unavailable")
        finally:
            with suppress(OSError):
                temporary.unlink(missing_ok=True)
            self.lock.release()
        return self.status()

    def close(self):
        self.stopped.set()
        if self.monitor is not None:
            self.monitor.join(timeout=10)
        with self.lock:
            for device in self.devices.values():
                device.close()
