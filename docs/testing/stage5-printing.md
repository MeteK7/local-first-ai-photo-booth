# Stage 5 local printing

## Behavior

- Print is available for the current session’s original photo or composed filmstrip. PostgreSQL records the job, the selected result, and the status reported by Windows. The customer can finish the session once the job is accepted by the booth.
- Each order supports 1–10 copies. Existing records are retained as one-copy orders. Each confirmed **Print Again** creates a new order, and repeated requests for the same previous order return the latest order without enqueueing another. A confirmed failure before submission can be retried. If the worker is interrupted during submission, it records an uncertain outcome and asks the customer to check the tray before confirming a repeat.
- To enable repeat orders on an existing booth, stop the backend and apply revision `20261209_18` with `.\.venv\Scripts\python.exe -m alembic -c .\backend\alembic.ini upgrade head` from the project root before restarting.
- The adapter validates a per-job Windows PrintTicket for the driver's **10 × 15 cm / 4 × 6 in.** form, applies it as a DEVMODE, and submits through GDI. It checks that the driver retains the selected paper, mode, orientation, media, quality, and resolution. It keeps the source bitmap's pixel dimensions and applies EXIF orientation. Bordered mode uses the largest aspect-ratio-preserving rectangle centered on the physical paper that stays inside all four hardware margins. Borderless mode requires an accepted driver borderless setting and a full-sheet imageable area. The application scales to fill and applies the selected horizontal and vertical crop alignment. Driver expansion may trim the edges further. Vertical and horizontal cut strips use bordered 2 × 6 in. or 6 × 2 in. targets.
- The booth shows when Windows has accepted or handed off the job. Physical print delivery is confirmed by checking the tray. An offline queue or a paper error gets a customer-facing status.

## Verification

- In **Administration → Printer Settings**, options come from the selected Windows driver and depend on the selected media and mode. Save validates both portrait and landscape tickets and writes the choice to `data/private/printer-settings.json` by default. An unsupported or conflicting settings combination is rejected before submission.
- Run `powershell.exe -NoProfile -STA -File scripts/tests/print-jpeg.Tests.ps1` from the project root with the Epson queue installed. It checks both modes with the GDI preview controller and saves supplemental XPS previews under `.tools/print-4r-check`. It checks the retained driver settings, balanced fit, fill and crop, two Epson quality choices, 4R page size, and embedded bitmap dimensions. It uses synthetic images and never sends a physical print.
- On an Epson L3356, print the same 3:2 photo once in each mode on supported 4R media. For Bordered, measure opposite margins and verify all edges are visible. For Borderless, inspect all four edges and compare the crop against the preview. Use a photo with visible edge markings to compare native expansion settings. Repeat with the desired quality and media type to confirm the physical output.

## Epson native borderless expansion

The installed Epson PrintCapabilities exposed borderless On/Off but no separate Expansion field. Use the Epson driver's native preferences dialog to capture that setting in the booth's borderless driver profile. Run this on the booth's normal Windows desktop under the account that runs the booth:

```powershell
powershell.exe -NoProfile -STA -ExecutionPolicy RemoteSigned -File .\scripts\print-jpeg.ps1 -Action Configure -Mode borderless -Printer "EPSON L3350 Series" -DriverProfileDirectory .\data\private
```

If you use `PHOTOBOOTH_DATA_ROOT`, supply its `private` subfolder instead. In the dialog, open the Epson preferences, select the matching photo paper and Borderless, then open **Settings** next to Borderless to adjust expansion. Confirm the dialog to save the profile. This command captures the dialog's driver ticket without printing or changing Windows queue defaults. It stores the profile per mode and queue. Use **Driver default** for the app's paper, quality and resolution to use those values from the native profile, or select matching options in Administration. Use the app's crop controls to align the image before any driver expansion.

## Earlier print verification

- Eight backend tests and three Angular tests passed. They cover ownership, safe retries, repeat requests, interrupted submissions, and the customer-facing offline state.
- The production build and Edge session regression passed. The Windows adapter reported the configured printer as unavailable when tested against a nonexistent queue.
- From the booth’s result screens in Edge, the Windows Epson queue accepted one photo and one filmstrip. Both showed the handoff status after reload and returned the original job on a repeated request.
- The operator confirmed both physical prints on the Epson L3356. The whole photo was centered in landscape, and all three filmstrip frames were centered in portrait.

## 4R half-image regression (2026-12-03)

- The installed `EPSON L3350 Series` queue defaulted to **Letter 8.5 × 11 in. (216 × 279 mm)** while the loaded Kodak Ultra Premium paper was **4R 102 × 152 mm**. The adapter previously inherited that large paper and centered the image on it, placing part of the image beyond the physical sheet.
- The adapter now selects the Epson driver's **10 x 15 cm (4 x 6 in)** form (`RawKind=285`, 400 × 600 hundredths of an inch). This is a per-job setting; Windows queue defaults are unchanged.
- Driver-backed previews also exposed stale Letter-sized `Graphics.VisibleClipBounds` after selecting 4R. Placement now uses the selected page's `PrintableArea`. The Epson driver returns portrait printable dimensions even for landscape, so those dimensions are aligned to `PageBounds` before fitting. `OriginAtMargins=false` uses the hardware printable origin.
- The pre-XPS regression used a substituted `PreviewPrintController` to check page size and image corners without spooling a job.
- All six previews and the unsupported-paper check passed under Windows PowerShell 5.1, the executable used by the booth. The original adapter fails the same regression with an 1100 × 850 Letter page. The three focused backend tests for retries/deduplication, file-only test printing, and physical-print arming also passed.
- Physical output for this correction still needs an operator check: load the 4R sheet, print a new result, and confirm all image edges are visible with the driver's small unprintable border.
