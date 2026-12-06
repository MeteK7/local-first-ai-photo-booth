# Stage 5 local printing

## Behavior

- Print is available for the current session’s original photo or composed filmstrip. PostgreSQL records the job, the selected result, and the status reported by Windows. The customer can finish the session once the job is accepted by the booth.
- Each result can send one copy. Repeated requests return the same job. A confirmed failure before submission can be retried. If the worker is interrupted during submission, it records an uncertain outcome and leaves the operator to check the printer.
- The Windows adapter uses the installed printer driver and `PrintDocument`. Every job selects the driver's native **10 × 15 cm / 4 × 6 in.** paper form for **4R 102 × 152 mm** stock. It applies JPEG orientation, centers the complete image, and fits it within that paper’s printable area without cropping or stretching. The maximum sizes are 6 × 4 in. for a photo, 2 × 6 in. for a portrait filmstrip, and 6 × 2 in. for a horizontal strip; strips are centered on a 4R sheet. Unsupported drivers fail before submission instead of falling back to Letter/A4.
- The booth shows when Windows has accepted or handed off the job. Physical print delivery is confirmed by checking the tray. An offline queue or a paper error gets a customer-facing status.

## Verification

- Eight backend tests and three Angular tests passed. They cover ownership, safe retries, repeat requests, interrupted submissions, and the customer-facing offline state.
- The production build and Edge session regression passed. The Windows adapter reported the configured printer as unavailable when tested against a nonexistent queue.
- From the booth’s result screens in Edge, the Windows Epson queue accepted one photo and one filmstrip. Both showed the handoff status after reload and returned the original job on a repeated request.
- The operator confirmed both physical prints on the Epson L3356. The whole photo was centered in landscape, and all three filmstrip frames were centered in portrait.

## 4R half-image regression (2026-12-03)

- The installed `EPSON L3350 Series` queue defaulted to **Letter 8.5 × 11 in. (216 × 279 mm)** while the loaded Kodak Ultra Premium paper was **4R 102 × 152 mm**. The adapter previously inherited that large paper and centered the image on it, placing part of the image beyond the physical sheet.
- The adapter now selects the Epson driver's **10 x 15 cm (4 x 6 in)** form (`RawKind=285`, 400 × 600 hundredths of an inch). This is a per-job setting; Windows queue defaults are unchanged.
- Driver-backed previews also exposed stale Letter-sized `Graphics.VisibleClipBounds` after selecting 4R. Placement now uses the selected page's `PrintableArea`. The Epson driver returns portrait printable dimensions even for landscape, so those dimensions are aligned to `PageBounds` before fitting. `OriginAtMargins=false` uses the hardware printable origin.
- Run `powershell -NoProfile -File scripts/tests/print-jpeg.Tests.ps1` from the repository root. This runs the production adapter with a substituted `PreviewPrintController`, checks one correctly sized page and all four colored image corners for landscape, portrait, square, vertical strip, horizontal strip, and 16:9 camera images, and saves preview PNGs under `.tools/print-4r-check`. It also checks rejection of unsupported paper using the installed Microsoft PDF driver. **No jobs are spooled and no paper is consumed.**
- All six previews and the unsupported-paper check passed under Windows PowerShell 5.1, the executable used by the booth. The original adapter fails the same regression with an 1100 × 850 Letter page. The three focused backend tests for retries/deduplication, file-only test printing, and physical-print arming also passed.
- Physical output for this correction still needs an operator check: load the 4R sheet, print a new result, and confirm all image edges are visible with the driver's small unprintable border.
