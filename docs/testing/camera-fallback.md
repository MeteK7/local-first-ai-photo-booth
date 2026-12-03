# Nikon and Logitech C270 camera verification

The camera manager reuses the existing worker protocol and customer endpoints. Camera selection is protected by the existing admin cookie and local mutation-origin checks. These changes require no database migration or additional Python packages. FFmpeg with DirectShow support is required only for Logitech.

## Automated checks

```powershell
Push-Location backend
..\.venv\Scripts\python.exe -m pytest tests/test_camera_management.py tests/test_camera_logitech.py tests/test_i18n.py
Pop-Location
npm --prefix .\frontend test -- --include="src/app/admin/camera-settings.spec.ts"
npm --prefix .\frontend run build
```

The tests simulate a missing or blocked primary, USB/capture errors, a worker timeout, primary recovery, slow recovery while backup frames continue, forced modes, ownership, both devices missing, settings persistence and failed saves. The adapter tests cover fragmented JPEG streams, fresh capture, stream expiry and failure cleanup. Hardware is not accessed by automated tests.

## Physical booth checks

1. Close other camera applications. Connect the Nikon in its normal supported shooting configuration and connect the Logitech C270. Check `ffmpeg -hide_banner -list_devices true -f dshow -i dummy`; it should list `Logitech HD Webcam C270`. FFmpeg exits with an error after this listing because `dummy` is not an input device.
2. Sign in to Administration. Choose Auto. Confirm the active camera is Nikon D5600, then open a customer session and check preview and full-resolution capture, autofocus and SD-card behavior.
3. Unplug or power off Nikon during preview. The same session should resume with the Logitech; Administration should identify it and explain that backup is active. The first failing request can take the existing worker timeout (6 seconds for preview, 22 for capture) before fallback. Repeated backup frames should continue without this delay.
4. Take a backup photo and verify a valid 1280 × 720 JPEG through preview/download and the existing composition/print paths. Reusing a capture request ID should still return the previously saved photo.
5. Reconnect Nikon. After its background check succeeds, the next request should use Nikon. Verify a new full-resolution Nikon capture. No test shutter exposure is taken by the recovery probe.
6. Force Nikon, then disconnect it. Confirm clear unavailable feedback and no Logitech capture. Reconnect it and confirm automatic recovery in Nikon mode. Repeat with Logitech mode, ensuring Nikon is never used in that mode.
7. Disconnect both. Confirm the app stays responsive and the capture control is disabled. Reconnect the selected camera and confirm preview resumes in the same session.
8. Select each mode, restart the server and reload Administration; the selected mode should survive. Also verify logout removes access to the camera settings endpoints.

Mode changes during an operation report busy without changing the saved selection. Ordinary camera busy/ownership errors do not trigger a second capture on another device. Keep the application launcher at one server worker, as for the existing Nikon integration. Switching cameras can change framing; fixed-camera Time Sculpture still applies its existing alignment checks.
