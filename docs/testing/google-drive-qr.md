# Google Drive QR delivery

## Deployment and account setup

The application remains on loopback. Drive mode makes outbound HTTPS requests and temporarily opens a loopback-only OAuth callback on a random port while an administrator authorizes the account. There is no public FastAPI endpoint, domain, tunnel or port forwarding.

Stop the booth before upgrading. From the application root in PowerShell:

```powershell
uv pip sync --python .\.venv\Scripts\python.exe .\backend\requirements.lock.txt
.\.venv\Scripts\python.exe -m alembic -c .\backend\alembic.ini upgrade head
npm --prefix .\frontend run build
```

Revision `20261203_16` adds QR settings, cloud photo records, action audit records and manually confirmed bulk selections. It preserves the previous Local Network mode and does not upload, delete or alter existing photos. Apply this migration to the production database yourself with the booth stopped. Automated integration tests migrate only `photobooth_test`.

1. Create the dedicated booth Google account and check its available storage. A new account does not automatically inherit a different account's 2 TB plan. Any eligible shared allocation must be configured separately through Google's supported account settings; otherwise provision storage on the booth account itself.
2. In [Google Cloud Console](https://console.cloud.google.com/), create a project and enable **Google Drive API**. Keep the project on the no-cost Standard Tier; this application does not configure billing or request paid quota upgrades.
3. Configure the OAuth application name, audience and required Google consent information honestly for this booth. Add the dedicated account as a test user during setup. Request only `https://www.googleapis.com/auth/drive.file`.
4. Create an OAuth client with application type **Desktop app**, not Web application or service account. Save its downloaded JSON locally as `data/private/drive-client.json`, under the configured `PHOTOBOOTH_DATA_ROOT`. Optionally set `PHOTOBOOTH_DRIVE_CLIENT_FILE` to another absolute backend-only path. Never paste credentials into chat or commit them.
5. For continuing production use, complete the appropriate Google consent/publishing configuration. External projects left in **Testing** receive seven-day refresh tokens when using Drive scopes. Follow any verification requirements shown by Google for your project and use; do not promise unattended operation with testing credentials. [OAuth expiration](https://developers.google.com/identity/protocols/oauth2#expiration), [scope guidance](https://developers.google.com/workspace/drive/api/guides/api-specific-auth).
6. Restart the booth using `scripts/start.ps1`. Sign into **Administration → QR download**, choose **Authorize or re-authorize Google**, then **Continue to Google**. Complete sign-in on this same booth computer, in its normal browser, with the dedicated account. Return to Administration and check the result. The authorization window lasts three minutes.
7. Use **Check connection** to verify the account. With no active customer sessions, select **Google Drive**. The dedicated private `PhotoBoothDownloads` folder is created lazily on the first requested upload. Keep this folder private, including its parent folders.

The OAuth owner is pinned in the local settings so accidentally authorizing a personal or different account cannot strand old deliveries or redirect new ones. Reauthorization must use the same booth account. Account replacement/migration is not provided by this feature.

On Windows, refresh tokens are encrypted with DPAPI for the Windows user running the booth and written atomically under `data/private/drive-token.bin`. Continue running under that Windows user; moving this encrypted token to another user or computer requires reauthorization. On other systems the file uses owner-only permissions. Protect the backend client JSON and database backups as well. Provider links and tokens are never placed in application request logs; cloud links are returned only to the customer who owns the selected result.

## Customer behavior

- Choose **Download on phone**, read the provider-specific EN/TR notice, then choose **Create QR**. The first action alone does not upload anything in Drive mode.
- Only the exact selected original, composition, Creative Studio or completed AI result is uploaded. Additional source photos, intermediate files and other versions are not uploaded. Filenames are random; test uploads have a `TEST-` prefix and private test metadata.
- The individual JPEG is shared as `anyone / reader` with discovery disabled. The enclosing folder is never shared by the application. Public editing/discoverable permissions changed externally are flagged for review rather than silently accepted.
- The QR uses the official `webContentLink` returned by Drive, with the official `webViewLink` as a fallback. Resource keys in those returned URLs are preserved. No URL rewriting, shortening or undocumented direct-download patterns are used. [Official browser downloads](https://developers.google.com/workspace/drive/api/guides/manage-downloads#download_blob_file_content_in_a_browser).
- Customers use mobile data or another internet connection. Google supports anonymous link viewing; no Google account is required for an anonymously shared file. Browser save prompts, previews, cookie restrictions, app handoff and Google warnings can vary. Do not claim a universal one-tap save into the phone's photo library.
- The QR is shown only after upload and anonymous Viewer sharing are verified. No automatic LAN fallback is used on error.
- Repeated requests reuse the same per-session, exact-result record and reserved remote file ID. Files are not shared between sessions, including developer sessions that reuse a local original. A canceled session therefore cannot delete another session's cloud copy.
- A file restricted, removed, trashed or made unsafe after successful delivery is not automatically re-created or re-shared. Prepare requests and manual status refreshes observe its real Drive state by file ID, including moves.
- Finishing a session leaves the link and photo in Drive. Shutting down the booth after upload does not require the kiosk to serve the file. Availability still depends on Google, account access and download restrictions.
- Local Network mode keeps its existing subnet/host restrictions and ten-minute default expiry. Its notice remains separate. It starts only when that mode is selected and a LAN bind is configured.

## Retention, cancellation and operator controls

There is no automatic link expiry, age-based deletion or scheduled general cleanup.

Administration provides a paginated list with authenticated local thumbnails, upload time, age, session reference, file size, separate local/cloud/sharing facts, test markers and last status check. These are last-observed facts, not a claim of continuous synchronization. No extra cloud image fetches are made for thumbnails.

- **Restrict access** removes anonymous permissions and verifies the resulting sharing state. It keeps both copies. Named users and the owner can retain access; already downloaded copies cannot be recalled. If a parent folder still grants anonymous access, the operation reports an unconfirmed restriction instead of claiming success. The administrator must resolve the parent-folder sharing deliberately in Drive.
- **Delete permanently** requires confirmation in the application, calls `files.delete`, and keeps local photos and session records. Moving files to trash is not used for this action.
- **Restrict/Delete older photos** first snapshots the exact local record IDs and shows their count for confirmation. Only those IDs are processed in small request batches while the admin page remains open. No background bulk job runs after the page is closed. The final progress includes failures; a partial operation is not reported as wholly successful. Unconfirmed selections expire after 15 minutes.
- **Refresh all photo statuses** reads real remote metadata and effective anonymous permissions by file ID. It detects moves, trash and access changes. A 404 means *missing or inaccessible*, not proof of deletion. “Deleted” requires an acknowledged delete response. A trashed file is shown as **In trash (link may still work)**.
- Mode changes are blocked while any unexpired customer session is active and recorded with the administrator ID and timestamp in `qr_audit`.

**Cancellation is the sole automatic deletion exception.** Local cancellation and the request to delete every uploaded copy belonging to that session are committed together. The customer is told when cloud deletion is pending and links might still work. A dedicated retry loop processes only canceled sessions, including test sessions canceled at startup. It resumes pending work after restart and while the booth is running with connectivity. It does not expire completed sessions or other files by age.

Cancellation and an in-flight upload are coordinated through the persisted file ID and desired access state. Once canceled, the upload cannot publish a QR; any remote copy that was already created is tracked for deletion. If Google accepted an operation but its response was lost, retry/reconciliation does not allocate another upload ID. A missing/inaccessible file after a delete timeout remains unconfirmed for operator review rather than falsely marked permanently deleted. Pending deletion cannot be enforced while the kiosk is switched off or Google authorization is unavailable.

## Developer mode and verification

Real Drive test uploads are OFF on startup and whenever developer mode changes or expires. Enable developer mode first, then explicitly enable **Allow real Drive uploads from developer test sessions** in QR Administration before starting the test session. Uploading still requires the customer-side sharing action. Test records remain visibly marked and use real storage/sharing. Finish or cancel the session before changing this permission.

All automated tests use a fake remote provider or mocked official API responses. HTTP guards also block external `httplib2` and `requests` traffic, in addition to existing `httpx` guards. No real Google account, customer photo, camera or printer is used by these tests.

Verification completed on December 3, 2026:

- Full backend regression run: 361 passed. Subsequent focused checks cover the final session-provider response, original LAN regression, upload/cancellation concurrency, per-session isolation, listener shutdown and Google adapter behavior.
- Angular unit suite: 89 passed.
- Edge browser checks: 5 passed, covering EN/TR administration confirmations, pagination, trash status, customer upload notices, narrow layouts, pending cancellation and failure without LAN fallback. All APIs were intercepted.
- Production Angular build passed within the existing initial bundle budget. The QR administration code is loaded on demand.
- All 56 installed Python packages are compatible; Alembic's read-only schema check reported no new upgrade operations against the migrated test database.
- Screenshots of the English admin section and narrow Turkish customer screen were visually inspected. Real Google account authorization and physical Android/iOS downloads remain unverified, as recorded below.

```powershell
Push-Location backend
$env:PHOTOBOOTH_RUN_DB_TESTS = '1'
..\.venv\Scripts\python.exe -m pytest tests/test_delivery.py tests/test_drive_delivery.py
Remove-Item Env:PHOTOBOOTH_RUN_DB_TESTS
Pop-Location
npm --prefix .\frontend test
npm --prefix .\frontend run build
Push-Location frontend
npx playwright test --config playwright.qr.config.ts
Pop-Location
```

Required real-phone acceptance checks remain outstanding until the dedicated account is authorized and physical devices are available. Desktop/mobile-sized browser screenshots with a mocked Drive API do not count as Android/iOS Drive download verification.

| Check | Android Chrome, physical phone | iOS Safari, physical phone |
| --- | --- | --- |
| Signed out of Google; mobile data only; kiosk Wi-Fi disconnected | Not yet tested | Not yet tested |
| Scan a real QR; record any preview, account prompt, app handoff, download/save confirmation and final file location | Not yet tested | Not yet tested |
| Confirm the exact selected image was saved and another customer's photos/folder cannot be browsed | Not yet tested | Not yet tested |
| Turn kiosk off after upload; use the same QR | Not yet tested | Not yet tested |
| Restrict anonymous permission; retry in a fresh browser session | Not yet tested | Not yet tested |
| Permanently delete; retry a fresh request instead of a cached image | Not yet tested | Not yet tested |
| Cancel online; cancel offline and reconnect; confirm pending notice and eventual revocation | Not yet tested | Not yet tested |

For an intentional live verification, use only operator-approved sample/test images, enable real test uploads explicitly, record the device and browser versions and customer-visible behavior, and manually restrict/delete any finished test copies afterward. Do not silently enable uploads or perform bulk deletion against production records for a test.

## Google policies and limits reviewed December 3, 2026

This feature uses documented upload, sharing and deletion APIs; it does not attempt to bypass Google's access controls or quotas. The Google One storage subscription is not a public-download availability guarantee. High public-download traffic can trigger temporary restrictions even with unused storage. Google recommends dedicated hosting/storage for large public file distribution. [Download restrictions](https://support.google.com/drive/answer/2423534).

Google's current REST API quotas are expressed in quota units, with per-project and per-user limits. The documentation describes Standard Tier operation without Google Cloud charges and a billing/limits transition on April 1, 2027. Keep this project on Standard Tier to retain the no-paid-infrastructure constraint; monitor the actual Cloud Console quotas before rollout. The 5,000 daily MCP-tool limit is not the REST API limit for this integration. Do not enroll in a paid tier or claim an internal-use exception automatically. [Current Drive API quotas and tier rules](https://developers.google.com/workspace/drive/api/guides/quotas).

Drive's [Terms](https://support.google.com/drive/answer/2450387), [abuse policies](https://support.google.com/docs/answer/148505) and [API User Data Policy](https://developers.google.com/terms/api-services-user-data-policy) continue to apply. Public sharing by itself is a supported feature, but account/content restrictions, inappropriate data use or quota abuse can still block delivery. Use accurate operator and customer disclosures, the limited scope and Google-required OAuth/privacy information. No universal policy-compliance or production-uptime guarantee is inferred from a paid storage subscription. If the OAuth integration is distributed publicly, review Google's published privacy-policy and verification requirements before distribution; an in-product sharing notice does not replace them.
