# Recent Sessions reporting

The redesign stays inside the existing Administration Recent Sessions position.
Other administration sections, customer layouts, hardware settings and authorization
are unchanged. No new runtime dependencies, analytics service or photo previews are added.

## Reporting definitions

- The reporting timezone is the booth's existing `PHOTOBOOTH_AI_TIMEZONE` configuration
  (default `Europe/Istanbul`). Dates are inclusive local calendar dates, converted to
  UTC midnight boundaries on the server. Last 7/30 Days include today.
- All summary cards, hourly activity and history use the cohort of customer sessions
  **started** in that date range. History status, experience and UUID filters narrow
  the table; they do not change the date-wide summary cards or chart.
- Customer sessions exclude `booth_sessions.is_test = true`, including their captures.
- Captures count persisted `original_photos` with `source = camera`, once per unique
  capture record. Single and Multi-Photo are separate subtotals. AI results, generated
  compositions, imports and prepared previews do not add captures. Existing request
  and capture-slot uniqueness continues to deduplicate retries.
- Completed is the stored completed lifecycle state. Completion rate is completed /
  all started sessions. With no sessions, the rate is unavailable rather than 0/0.
- Hourly activity aggregates session starts by local hour across all selected dates.
  The API returns all 24 buckets. The chart displays the actual occupied span with
  zero-activity hours between it; a single occupied hour includes adjacent hours.
  An empty period displays all 24 hours. All tied peak hours are highlighted.
- Expired remains a derived status: an active row whose `expires_at <= now`. No stored
  lifecycle state or old record is rewritten. Expired duration stops at the expiry
  limit and is labelled as a limit, not a measured last-customer-action time.
- Retakes are successful captures beyond one for Single Photo or beyond the configured
  capture-plan count for Multi-Photo. Existing Multi-Photo slot replay does not take
  another photograph. Failed shutter requests are not successful captures or retakes.
- Final images are distinct completed AI results, saved compositions, and explicitly
  selected/delivered assets. Original/Classic selections are recorded at session finish,
  download requests, print-order creation or QR creation. Prepared Creative Studio
  caches and ordinary preview requests are excluded. Repeating delivery of the same
  asset does not add a final image. This is an output count, not proof of a download.
- New sessions retain the initial interface language and update it to the language at
  session finish. Existing clients may omit the optional language and final-image fields.
- Older sessions retain unknown language/coverage. Their final-image count is shown as
  unavailable or a known lower bound (`≥`). Missing operational history is labelled
  unavailable, not “Not requested.” Positive existing job/asset evidence remains usable.

## Operational outcomes

Existing AI jobs, print jobs, originals, compositions and cloud-photo records are reused.
`session_operations` preserves only the latest photography/printing/QR/cloud request
outcome per session and operation, including failures before a durable job is created.
Its timestamp guard prevents an older slow request overwriting a newer attempt.
Local QR link deletion/expiry therefore does not erase the fact that a link was created.
An interrupted synchronous request eventually becomes unknown, not permanently pending.

`session_final_images` retains unique explicit final-output selections. It stores asset
identifiers and kinds, never images, prompts or customer identity information.

AI/cloud/print groups can show mixed outcomes. Existing print `submitted` and `sent`
states are presented as **Job submitted**, not physically printed. QR success means
**Link created**. Cloud success means uploaded, including when subsequent sharing fails;
neither establishes a customer download. Latest failed attempts are not hidden behind
earlier successful jobs, and outcome counts count records rather than duplicate requests.

## API and refresh

Authenticated existing administrator access is required for both new read endpoints:

- `GET /api/admin/sessions?period=today&page=1&page_size=5`
- `GET /api/admin/sessions/{uuid}`

Periods: `today`, `yesterday`, `last7`, `last30`, `month`, `all`, `custom`.
Custom dates use `from_date=YYYY-MM-DD&to_date=YYYY-MM-DD`. Optional history filters:
`q` (full/partial UUID), `status` (`all`, `active`, `completed`, `canceled`, `expired`),
`experience` (`all` or an existing Experience enum value). Page sizes: 5, 10, 25, 50.
Newest starts appear first, with UUID as a stable tie-breaker. Out-of-range pages clamp
to the final page. Search/date/filter validation runs on the server.

Database aggregation and bounded page metadata queries replace client-side filtering
of the old 30 records. The legacy overview response remains compatible with existing
consumers, but it is no longer the source of the Recent Sessions table.

The new section and open details refresh every 30 seconds while the document is visible.
Filters and page selection persist; stale in-flight responses are ignored. Search is
debounced. Refresh errors preserve loaded data and indicate that it may be out of date.

## Rollout

The additive migrations are `20261213_27` and `20261213_28`; readiness expects the latter.
They preserve all existing sessions, photographs, jobs and cloud records. They add
nullable session metadata, two small session-level record tables and reporting indexes.
They do not backfill invented historical information or change retention policies.

With the booth idle and stopped, apply and rebuild from the project root:

```powershell
.\.venv\Scripts\python.exe -m alembic -c .\backend\alembic.ini upgrade head
npm --prefix .\frontend run build
.\scripts\start.ps1
```

## Verification

Backend reporting tests use the verified loopback `photobooth_test` database and an outer
rollback transaction. They exercise local date boundaries/DST, all 24 hour buckets,
test-session exclusion, derived expiration, pagination and validation, historical unknowns,
precise outcomes, capture retries, preview exclusion, delivery deduplication and QR history
after temporary links disappear. The complete backend suite also exercises existing
capture, developer reuse, AI, printing, QR, kiosk and composition behavior.

Frontend tests cover filter/page persistence across periodic refresh, debounced search,
custom dates, stale responses, localized details, UUID copy and accurate outcome labels.
Isolated Edge checks cover English/Turkish at 390, 768 and 1440 pixel widths, including
pagination, preserved filters, dialog opening/closing and lack of page overflow.

Verified on 13 December 2026: 450 existing/new backend tests passed, followed by the
two additional reporting edge cases (six reporting tests total); all 121 frontend
tests passed. Angular production build passed with its 550 kB initial-bundle warning
(632.31 kB actual; below the configured 1 MB error limit). Both migrations were applied
to the backed-up local booth while idle. Existing session/asset/job/cloud row counts
were unchanged, readiness returned 200, and both reporting endpoints returned 401
without administrator authentication.
