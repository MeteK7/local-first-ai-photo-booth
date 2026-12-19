"""Logitech C270 live JPEGs through the installed FFmpeg DirectShow input."""

import shutil
import subprocess
from ctypes import Structure, byref, c_size_t, c_uint32, c_uint64, c_void_p, sizeof
from threading import Condition, Thread
from time import monotonic

from app.camera import CameraDetails, CameraFailure, CameraStatus

MODEL = "Logitech HD Webcam C270"
UNAVAILABLE = "Logitech HD Webcam C270 is unavailable. Connect it, allow camera access in Windows, and close other camera applications."
JPEG_LIMIT = 4 * 1024 * 1024


class ProcessJob:
    """Ensure a forcibly terminated camera worker cannot leave FFmpeg running."""

    def __init__(self, process):
        from ctypes import WinDLL

        class BasicLimits(Structure):
            _fields_ = [("process_time", c_uint64), ("job_time", c_uint64),
                        ("flags", c_uint32), ("min_ws", c_size_t), ("max_ws", c_size_t),
                        ("active", c_uint32), ("affinity", c_size_t),
                        ("priority", c_uint32), ("scheduling", c_uint32)]

        class Limits(Structure):
            _fields_ = [("basic", BasicLimits), ("io", c_uint64 * 6),
                        ("process_memory", c_size_t), ("job_memory", c_size_t),
                        ("peak_process", c_size_t), ("peak_job", c_size_t)]

        self.api = WinDLL("kernel32", use_last_error=True)
        self.api.CreateJobObjectW.argtypes = (c_void_p, c_void_p)
        self.api.CreateJobObjectW.restype = c_void_p
        self.api.SetInformationJobObject.argtypes = (c_void_p, c_uint32, c_void_p, c_uint32)
        self.api.AssignProcessToJobObject.argtypes = (c_void_p, c_void_p)
        self.api.CloseHandle.argtypes = (c_void_p,)
        self.handle = self.api.CreateJobObjectW(None, None)
        limits = Limits()
        limits.basic.flags = 0x2000  # JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        if (not self.handle
                or not self.api.SetInformationJobObject(self.handle, 9, byref(limits), sizeof(limits))
                or not self.api.AssignProcessToJobObject(self.handle, int(process._handle))):
            self.close()
            raise OSError("Cannot supervise the webcam capture process.")

    def close(self):
        if self.handle:
            self.api.CloseHandle(self.handle)
            self.handle = None


class LogitechC270:
    def __init__(self, ffmpeg_path="ffmpeg", *, device: str | None = None):
        self.ffmpeg_path = ffmpeg_path
        self.device = device or MODEL
        self.process = None
        self.job = None
        self.reader = None
        self.condition = Condition()
        self.latest = None
        self.sequence = 0
        self.frame_at = 0.0
        self.preview_owner = None
        self.preview_until = 0.0

    def _open(self):
        if self.process is not None and self.process.poll() is None:
            return
        self.close()
        executable = shutil.which(self.ffmpeg_path)
        if not executable:
            raise CameraFailure("FFmpeg is required for the Logitech webcam. Install FFmpeg or configure its executable path.")
        try:
            self.process = subprocess.Popen([
                executable, "-hide_banner", "-loglevel", "error", "-nostdin",
                "-f", "dshow", "-rtbufsize", "16M", "-video_size", "1280x720",
                "-framerate", "10", "-i", f"video={self.device}", "-an",
                "-c:v", "mjpeg", "-q:v", "2", "-threads", "1",
                "-f", "image2pipe", "-flush_packets", "1", "pipe:1",
            ], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                creationflags=subprocess.CREATE_NO_WINDOW)
            self.job = ProcessJob(self.process)
        except OSError:
            self.close()
            raise CameraFailure(UNAVAILABLE) from None
        self.preview_until = monotonic() + 4
        self.reader = Thread(target=self._read_frames, args=(self.process,), daemon=True)
        self.reader.start()

    def _read_frames(self, process):
        buffer = bytearray()
        try:
            while chunk := process.stdout.read1(65536):
                buffer.extend(chunk)
                while True:
                    start = buffer.find(b"\xff\xd8\xff")
                    end = buffer.find(b"\xff\xd9", max(start, 0))
                    if start < 0 or end < 0:
                        break
                    jpeg = bytes(buffer[start:end + 2])
                    del buffer[:end + 2]
                    with self.condition:
                        if self.process is not process:
                            return
                        self.latest, self.frame_at = jpeg, monotonic()
                        self.sequence += 1
                        self.condition.notify_all()
                if len(buffer) > JPEG_LIMIT:
                    break
        except (OSError, ValueError):
            pass
        finally:
            with self.condition:
                self.condition.notify_all()

    def _frame(self, *, fresh=False):
        self._open()
        sequence = self.sequence if fresh else -1
        deadline = monotonic() + 4
        with self.condition:
            while (self.latest is None or self.sequence <= sequence
                   or monotonic() - self.frame_at > 1):
                remaining = deadline - monotonic()
                if remaining <= 0 or self.process.poll() is not None:
                    break
                self.condition.wait(min(remaining, .2))
            if (self.latest is not None and self.sequence > sequence
                    and monotonic() - self.frame_at <= 1 and self.process.poll() is None):
                self.preview_until = monotonic() + 4
                return self.latest
        self.close()
        raise CameraFailure(UNAVAILABLE)

    def status(self):
        self._frame()
        return CameraStatus(state="ready", model=MODEL, live_view=True, capture=True)

    def details(self):
        return CameraDetails(status=self.status())

    def _claim(self, owner):
        if self.preview_owner is not None and self.preview_owner != owner:
            raise CameraFailure("Another booth session is using the camera.", 409)
        self.preview_owner = owner

    def frame(self, owner):
        self._claim(owner)
        jpeg = self._frame()
        self.preview_owner = owner  # _open can reset an expired stream
        return jpeg

    def capture(self, owner):
        self._claim(owner)
        jpeg = self._frame(fresh=True)
        self.preview_owner = owner
        return jpeg

    def stop_idle_preview(self):
        if self.process is not None and monotonic() >= self.preview_until:
            self.close()

    def close(self):
        process, self.process = self.process, None
        if process is not None:
            if process.poll() is None:
                process.terminate()
                try:
                    process.wait(timeout=1)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait(timeout=1)
            if self.reader is not None:
                self.reader.join(timeout=1)
            process.stdout.close()
        if self.job is not None:
            self.job.close()
        self.job = self.reader = self.latest = self.preview_owner = None
        self.frame_at = self.preview_until = 0.0
