from io import BytesIO
from threading import Event, Thread
from time import monotonic
from types import SimpleNamespace
from uuid import uuid4

import pytest
from PIL import Image

from app.camera import CameraFailure
from app.camera_logitech import LogitechC270


def jpeg(color):
    with BytesIO() as output:
        Image.new("RGB", (64, 48), color).save(output, "JPEG")
        return output.getvalue()


def test_reader_reassembles_fragmented_jpegs_and_keeps_latest_only():
    first, second = jpeg("red"), jpeg("blue")
    chunks = iter([b"noise" + first[:2], first[2:-1], first[-1:] + second[:11], second[11:], b""])
    process = SimpleNamespace(stdout=SimpleNamespace(read1=lambda size: next(chunks)))
    camera = LogitechC270()
    camera.process = process
    camera._read_frames(process)
    assert camera.sequence == 2
    assert camera.latest == second


def test_a_closed_stream_cannot_overwrite_a_replacement_stream():
    old = SimpleNamespace(stdout=BytesIO(jpeg("red")))
    camera = LogitechC270()
    camera.process = object()
    camera._read_frames(old)
    assert camera.latest is None


def test_capture_waits_for_a_frame_after_the_shutter_request(monkeypatch):
    camera = LogitechC270()
    first, second = jpeg("red"), jpeg("green")
    camera.process = SimpleNamespace(poll=lambda: None)
    camera.latest, camera.frame_at = first, monotonic()
    monkeypatch.setattr(camera, "_open", lambda: None)
    waiting = Event()
    wait = camera.condition.wait

    def signal_wait(timeout):
        waiting.set()
        return wait(timeout)

    monkeypatch.setattr(camera.condition, "wait", signal_wait)

    def deliver():
        assert waiting.wait(2)
        with camera.condition:
            camera.latest, camera.frame_at = second, monotonic()
            camera.sequence += 1
            camera.condition.notify_all()

    thread = Thread(target=deliver)
    thread.start()
    try:
        assert camera.capture(uuid4()) == second
    finally:
        thread.join(3)


def test_stale_or_disconnected_stream_is_released_and_reported(monkeypatch):
    camera = LogitechC270()
    camera.process = SimpleNamespace(poll=lambda: 1)
    camera.latest, camera.frame_at = jpeg("red"), monotonic() - 10
    monkeypatch.setattr(camera, "_open", lambda: None)
    closed = []
    monkeypatch.setattr(camera, "close", lambda: closed.append(True))
    with pytest.raises(CameraFailure, match="Logitech HD Webcam C270 is unavailable"):
        camera.frame(uuid4())
    assert closed == [True]


def test_preview_ownership_and_idle_release(monkeypatch):
    camera = LogitechC270()
    camera.preview_owner = uuid4()
    with pytest.raises(CameraFailure) as failure:
        camera.capture(uuid4())
    assert failure.value.status == 409
    camera.process = object()
    camera.preview_until = monotonic() - 1
    closed = []
    monkeypatch.setattr(camera, "close", lambda: closed.append(True))
    camera.stop_idle_preview()
    assert closed == [True]


def test_missing_ffmpeg_explains_installation_requirement(monkeypatch):
    monkeypatch.setattr("app.camera_logitech.shutil.which", lambda _: None)
    with pytest.raises(CameraFailure, match="FFmpeg is required"):
        LogitechC270("missing-ffmpeg").status()
