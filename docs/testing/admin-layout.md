# Administration layout and operational overview

Administration now uses five horizontal sections beneath the application header:

- **Overview:** database/schema health, camera selection and availability, printer driver availability, delivery mode/Drive authorization, operational warnings, and links to the relevant settings. No usage analytics appear here.
- **Sessions:** the existing Recent Sessions component, unchanged, including its chart, date filters, history filters, pagination, and details dialog.
- **Devices:** the existing camera and printer components.
- **Photo Delivery:** the existing QR/Drive administration component and photo/sharing controls.
- **Maintenance:** the existing developer/replay tools, storage location, diagnostics entry point, sign-out, and detailed kiosk controls.

The navigation is a touch-sized, single-row tab list. It scrolls horizontally on narrow displays instead of wrapping or shrinking the controls. The active tab has a persistent border/underline and supports Left/Right, Home, and End keys. The application header and maintenance banner remain visible; a ResizeObserver accounts for their actual heights, including language changes and the native host's injected Return to Windows button.

The layout uses local component state on the existing `/admin` route. Settings and Sessions are mounted on first visit and retained while switching sections, preserving filters, pagination, and unsaved printer selections. Hidden panels are excluded from layout and focus navigation. Authorization loss removes the authenticated panels. The existing backend authorization, KioskState activity/inactivity handling, global maintenance banner, and Lock Kiosk / Return to Customer Mode action are retained. No backend code, API contract, database migration, or saved setting changes are required.

The Booth management / Administration / signed-in account heading appears only on Overview (and the unauthenticated entry screen). Selecting a section resets the document to the top instead of scrolling to its content. Programmatic tab focus is limited to keyboard navigation; clipped tabs are revealed with horizontal-only scrolling. The shared yellow administrator banner and its return action remain visible across sections.

## Health-check semantics

Overview performs independent read-only checks against the existing readiness, camera settings, printer settings, and QR settings endpoints. It refreshes initially, on return to Overview, or when Refresh checks is selected. The last check time is shown; these are snapshots, not a promise that equipment remains available.

- Readiness HTTP 503 bodies retain their known database/storage results. A transport failure is shown as unable to verify rather than as a healthy result.
- Camera readiness requires an active camera with capture capability. Auto fallback, missing/busy cameras, and active developer testing are surfaced for operator review.
- Printer capabilities establish driver/configuration availability. They do not establish physical connection, paper, ink, or successful physical printing. Configuration diagnostics also require attention.
- Google Drive authorization is reported when cloud delivery is selected. Unused Drive configuration does not flag a local-delivery outage.
- Local mode is labelled configured. The existing admin API does not expose the local phone listener's readiness; Overview explicitly does not claim that phone connectivity was verified. It does not create a customer session to probe the customer-only availability endpoint.

All new labels and notices are provided in English and Turkish. No new runtime dependencies were introduced.

## Validation

- **32 focused unit checks passed** across administration and shared kiosk state, including known/unknown health failures, independent results, printer limitations, local/cloud distinctions, authentication gating, cached Sessions filters, language switching, and removal of cached maintenance UI on authorization loss.
- **14 isolated browser checks passed**, covering the new layout plus existing camera, developer-source/replay controls, kiosk login/lock, and QR sharing/deletion/pagination workflows in both languages. Layout checks exercise 1440 × 1000 landscape, 768 × 1024 portrait, and 390 × 844 narrow displays, including sticky offsets, horizontal tab scrolling, minimum touch dimensions, no document overflow, retained printer drafts, and switching without page reloads.
- The production frontend build succeeds. The existing 550 kB initial bundle warning remains; its configured limit was not changed.
- Browser tests use the loopback-only static preview server with mocked booth APIs. They do not change live settings, operate hardware, upload photos, or issue AI generation requests. Physical hardware and phone-network handoff checks remain operator tasks.

Run focused unit checks from the project root:

```powershell
npm --prefix .\frontend test -- --include=src/app/admin/*.spec.ts --include=src/app/shared/kiosk-state.spec.ts
npm --prefix .\frontend run build
```

For isolated browser checks, run `node e2e/serve-qr-preview.cjs` from `frontend` in one terminal. In another, from the project root:

```powershell
$env:PHOTOBOOTH_TEST_URL = 'http://127.0.0.1:8022'
npm --prefix .\frontend run e2e -- admin-layout.spec.ts kiosk.spec.ts camera-settings.spec.ts qr-downloads.spec.ts developer-mode.spec.ts --workers=1
```
