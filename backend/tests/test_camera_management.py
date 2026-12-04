from io import BytesIO
import sys
from threading import Event, Thread
from types import SimpleNamespace
from uuid import UUID, uuid4

import pytest
from PIL import Image

from app.camera import CameraDetails, CameraFailure, CameraStatus, camera_worker
from app.camera_manager import CameraManager, MODELS


class Device:
    def __init__(self, kind):
        self.kind = kind
        self.state = "ready"
        self.errors = {}
        self.calls = []
        with BytesIO() as output:
            Image.new("RGB", (64, 48), "navy").save(output, "JPEG")
            self.jpeg = output.getvalue()

    def run(self, operation, owner=None):
        self.calls.append((operation, owner))
        if error := self.errors.get(operation):
            raise error
        status = CameraStatus(state=self.state, model=MODELS[self.kind], live_view=True, capture=True)
        if operation in {"frame", "capture"}:
            if self.state != "ready":
                raise CameraFailure(f"{self.kind} disconnected")
            return self.jpeg
        return CameraDetails(status=status, iso=400) if operation == "details" else status

    def status(self): return self.run("status")
    def probe(self): return self.run("probe")
    def details(self): return self.run("details")
    def frame(self, owner): return self.run("frame", owner)
    def capture(self, owner): return self.run("capture", owner)
    def close(self): self.calls.append(("close", None))


@pytest.fixture
def cameras(tmp_path):
    camera = CameraManager(False, tmp_path)
    camera.enabled = True
    camera.devices = {kind: Device(kind) for kind in MODELS}
    yield camera
    camera.close()


def test_auto_prefers_nikon_and_keeps_existing_details_and_owner(cameras):
    assert cameras.status().active_camera == "nikon"
    assert cameras.details().iso == 400
    owner = uuid4()
    assert cameras.frame(owner) == cameras.devices["nikon"].jpeg
    assert cameras.capture(owner) == cameras.devices["nikon"].jpeg
    assert cameras.devices["logitech"].calls == []
    assert ("capture", owner) in cameras.devices["nikon"].calls


@pytest.mark.parametrize("state", ["unavailable", "blocked"])
def test_auto_falls_back_when_nikon_cannot_operate(cameras, state):
    cameras.devices["nikon"].state = state
    status = cameras.status()
    assert (status.state, status.active_camera, status.mode) == ("ready", "logitech", "auto")


@pytest.mark.parametrize("operation", ["frame", "capture"])
@pytest.mark.parametrize("code", [503, 504, 422, 502])
def test_failure_or_worker_timeout_retries_on_backup_with_same_owner(cameras, operation, code):
    cameras.status()
    cameras.devices["nikon"].errors[operation] = CameraFailure("USB interrupted", code)
    owner = uuid4()
    assert getattr(cameras, operation)(owner) == cameras.devices["logitech"].jpeg
    assert cameras.active == "logitech"
    assert (operation, owner) in cameras.devices["logitech"].calls


def test_backup_keeps_serving_while_failed_primary_is_cooling_down(cameras):
    cameras.devices["nikon"].state = "unavailable"
    cameras.status()
    calls = len(cameras.devices["nikon"].calls)
    cameras.frame(uuid4())
    cameras.status()
    assert len(cameras.devices["nikon"].calls) == calls


def test_recovery_returns_to_nikon_between_operations(cameras):
    cameras.devices["nikon"].state = "unavailable"
    assert cameras.status().active_camera == "logitech"
    cameras.devices["nikon"].state = "ready"
    cameras.retry_at = 1
    cameras._recover_primary()
    assert cameras.active == "logitech"
    owner = uuid4()
    cameras.capture(owner)
    assert cameras.active == "nikon"
    assert ("capture", owner) in cameras.devices["nikon"].calls


def test_hung_recovery_never_blocks_backup_frames(cameras):
    cameras.devices["nikon"].state = "unavailable"
    cameras.status()
    entered, release = Event(), Event()

    def blocked_probe():
        entered.set()
        assert release.wait(3)
        raise CameraFailure("timed out", 504)

    cameras.devices["nikon"].probe = blocked_probe
    cameras.retry_at = 1
    thread = Thread(target=cameras._recover_primary)
    thread.start()
    try:
        assert entered.wait(1)
        cameras.frame(uuid4())
        assert cameras.active == "logitech"
    finally:
        release.set()
        thread.join(3)


@pytest.mark.parametrize("mode,other", [("nikon", "logitech"), ("logitech", "nikon")])
def test_forced_modes_never_fall_back_and_reconnect(cameras, mode, other):
    cameras.set_mode(mode)
    cameras.devices[other].calls.clear()
    cameras.devices[mode].state = "unavailable"
    assert cameras.status().state == "unavailable"
    with pytest.raises(CameraFailure):
        cameras.capture(uuid4())
    assert cameras.devices[other].calls == []
    cameras.devices[mode].state = "ready"
    assert cameras.status().active_camera == mode


@pytest.mark.parametrize("mode", ["auto", "nikon", "logitech"])
def test_selection_survives_restart(cameras, tmp_path, mode):
    cameras.set_mode(mode)
    restarted = CameraManager(False, tmp_path)
    assert restarted.mode == mode
    restarted.close()


def test_unavailable_forced_mode_is_still_saved(cameras, tmp_path):
    cameras.devices["nikon"].state = "blocked"
    assert cameras.set_mode("nikon").state == "blocked"
    assert CameraManager(False, tmp_path).mode == "nikon"


def test_save_failure_preserves_current_mode(cameras, monkeypatch):
    def fail(*args, **kwargs): raise OSError("disk full")
    monkeypatch.setattr(type(cameras.settings_path), "replace", fail)
    with pytest.raises(CameraFailure, match="could not be saved"):
        cameras.set_mode("logitech")
    assert cameras.mode == "auto"
    assert not list(cameras.settings_path.parent.glob(".camera-settings-*.tmp"))


def test_busy_capture_does_not_switch_camera_or_settings(cameras):
    cameras.devices["nikon"].errors["capture"] = CameraFailure("busy", 409)
    with pytest.raises(CameraFailure): cameras.capture(uuid4())
    assert cameras.devices["logitech"].calls == []
    with cameras.lock:
        assert cameras.status().state == "busy"
        with pytest.raises(CameraFailure): cameras.set_mode("logitech")
    assert cameras.mode == "auto"


def test_sustained_nikon_busy_status_falls_back_but_short_busy_does_not(cameras):
    cameras.devices["nikon"].state = "busy"
    assert cameras.status().active_camera == "nikon"
    assert cameras.status().state == "busy"
    cameras.busy_since -= 11
    assert cameras.status().active_camera == "logitech"


def test_ownership_is_preserved_across_fallback(cameras):
    cameras.devices["nikon"].state = "unavailable"
    cameras.frame(uuid4())
    with pytest.raises(CameraFailure, match="Another booth session"):
        cameras.capture(uuid4())


def test_all_unavailable_and_disabled_cameras_report_clear_status(cameras, tmp_path):
    for device in cameras.devices.values(): device.state = "unavailable"
    status = cameras.status()
    assert status.state == "unavailable" and status.active_camera is None
    disabled = CameraManager(False, tmp_path)
    assert disabled.status().state == "unavailable"
    with pytest.raises(CameraFailure): disabled.frame(uuid4())


def test_invalid_saved_selection_defaults_to_auto(tmp_path):
    (tmp_path / "camera-settings.json").write_text('{"mode":"unknown"}')
    assert CameraManager(False, tmp_path).mode == "auto"


@pytest.mark.parametrize("healthy", [True, False])
def test_recovery_probe_validates_preview_and_releases_temporary_owner(monkeypatch, healthy):
    adapter = Device("nikon")
    adapter.stop_idle_preview = lambda: None
    if not healthy:
        adapter.errors["frame"] = CameraFailure("live view failed")
    monkeypatch.setitem(sys.modules, "app.camera_nikon", SimpleNamespace(NikonD5600=lambda: adapter))
    requests = iter([("probe", None), ("close", None)])
    sent = []
    connection = SimpleNamespace(poll=lambda _: True, recv=lambda: next(requests),
                                 send=sent.append, close=lambda: None)
    camera_worker(connection)
    assert ("frame", UUID(int=0)) in adapter.calls
    assert ("close", None) in adapter.calls
    assert sent[0][0] is healthy
