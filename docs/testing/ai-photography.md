# AI photography verification

AI adds a single-photo path beside Classic. Capture, static frame rendering, local creative treatments, multi-photo compositions, QR tokens and printer adapters keep their existing implementations. The existing `ai_jobs` queue and `effect` result kind are extended; the migration preserves old local-preview results and links. Consent is bound to the selected original, current notice version and provider, so agreeing to a local Mock demonstration cannot authorize a later external upload.

## Configuration

1. Apply Alembic through `20261202_15` before running the updated server. Only the isolated test database is migrated during automated verification.
2. For a local mock demonstration, set `PHOTOBOOTH_AI_PROVIDER=mock` and `PHOTOBOOTH_AI_MOCK_PREVIEW=1`; no key or internet is needed. The sample is explicitly labelled and is not an edit of the customer.
3. For live operation, use `PHOTOBOOTH_AI_PROVIDER=auto`, configure `PHOTOBOOTH_GEMINI_API_KEY` locally and restart. Use a billing-enabled project; never submit customer photos to unpaid services. No real API requests are made by tests.

The current default, `gemini-nano-banana-2.1`, supports 1K, 2K and 4K and the required 3:2 and 2:3 ratios. The [official image guide](https://aistudio.google.com/docs/image-generation?generate-content=true#aspect-ratios-and-image-size) lists 2K output at 2528 × 1696 or 1696 × 2528. 1K (1264 × 848 or 848 × 1264) is below our 300 dpi 6 × 4 inch targets; 4K increases cost without helping these print sizes. The model is configurable. REST uses `/v1/models/{model}:generateContent`, inline JPEG input and `generationConfig.imageConfig` for aspect ratio and output size. Google's default PNG output is accepted and normalized to the final print JPEG. No file upload, search grounding, conversation history or customer identifiers accompany the selected photo.

## Manual acceptance

- Capture an original, open each Classic frame collection and a creative treatment, then download and print as before.
- Choose AI. The heading and selected original remain visible beside the privacy notice link, an unchecked consent checkbox and the existing Continue / Back to Classic actions. No explanatory paragraphs or photo captions appear on the main consent screen. The link opens a native modal with the complete existing provider, international processing, retention and local-storage disclosures, plus the existing mode-specific and upload-timing notices. Check English and Turkish, Escape and Close, focus returning to the link, keyboard focus remaining within the modal and scrolling inside long notices while Close stays available. Opening or closing the notice must not change consent, and viewing or scrolling it is optional. The theme chooser and generation remain unavailable until the checkbox is selected and consent is continued. Notice interactions, checking consent and entering the theme picker must not submit a generation or upload the original. Verify the main screen fits 1920 × 1080, 1080 × 1920 and 1366 × 768 without scrolling in both languages.
- After capture, verify the full photographic Choice screen, prominent AI action and cream Classic card. Choosing Classic must reveal its existing layout; returning to the choice and opening Classic again must preserve the studio's selections. Check no-key, internet-offline, session-limit and daily-limit explanations without losing the photographic AI card or Classic access.
- Consent must show only the selected original and preserve the existing notice word for word inside its modal. Switch language with the checkbox checked, return to Classic, and retry a failed preview without sending any generation request. With existing jobs, the modal must say that no new upload happens at this step, rather than claiming the photo was never sent.
- Review all six themes in English and Turkish. Changing language changes names and notices without making a generation request. Disable a theme through the CLI and confirm it disappears.
- The Lookbook replaces the initial theme picker with photographic cards, the selected original, remaining creations and orientation-aware print options. Check English and Turkish at 1920 × 1080, 1080 × 1920 and 1366 × 768, plus a narrow-screen fallback. Opening the original, selecting a theme or changing the format must not upload or generate. Missing example photos must fall back to configured thumbnails; custom themes must remain selectable. Results must not contain the old theme buttons, theme heading, print-format selector or duplicate gallery action. Create another AI photo opens the Lookbook without submitting a request or spending an attempt; choose a theme and format there, then use Create my AI photo to generate. The results screen separates Create another AI photo from Change experience in the header and uses numbered saved-photo thumbnails with a clear selection marker. Lookbook uses Back to experiences for changing paths; Results uses Change experience, without duplicate Classic shortcuts. The original preview remains available in Lookbook and Classic remains available through the experience choice. Switching saved versions updates the displayed photo and its download, QR and print asset IDs together. Missing gallery thumbnails retain their number, theme name and selection action. View saved AI photos must preserve the selected result and delivery asset ID. Classic Studio and the New Year collection retain their existing layout and behaviour.
- Generate in both print orientations, including a Nikon image with rotated EXIF. Check the waiting state, exact result dimensions, 300 dpi, and recognisable identity with a consenting live test subject when the operator is ready to use the paid API.
- During generation return to Classic and confirm the original, frames and treatments remain usable. Return to AI to view completed results. Regenerate twice under the default limit; the fourth generation is blocked across every photo in the session. Saved AI results remain deliverable after reaching the cap.
- The Colour Room opens over the existing session during generation. Check its original photograph, elapsed time and configured maximum; reloading a pending job must preserve the elapsed wait. Colours are atmospheric and do not indicate progress. Quiet view and the system reduced-motion preference must stop the decorative motion.
- Complete a job while holding its preview response: the reveal and Continue button must wait for the actual image to load and decode. A failed or stalled preview must offer a preview retry without a new generation. Continue must open the saved result gallery, and Escape must return to Classic without cancelling the job.
- Confirm the selected AI version is used by direct download, phone QR and print. Selecting a different generated result must reset delivery controls to that result. A previously issued QR must keep serving its original selection until expiry.
- Remove the key or disconnect the internet. New AI requests must be disabled with an explanation, and Classic must continue to work.

## Automated coverage

Run the commands in the README. `tests/conftest.py` forces Mock, clears credential variables and blocks non-loopback HTTP transports. The Gemini REST contract is tested only with an in-memory fake transport; it cannot reach Google. New tests cover input metadata removal, proportional crop, EXIF-aware orientation, print resolution, consent and ownership, original preservation, persistent queue claims and recovery, idempotency, policy failures, retry limits, daily/session caps and reuse of QR/printing. Angular tests cover consent, waiting, fallback, locale changes, result selection and delivery. Existing suites continue to cover frames, creative preloading, capture and multi-photo delivery.

`frontend/e2e/ai-colour-room.spec.ts` intercepts every API request with local Mock fixtures, including QR and print actions. It covers the image-readiness gate, Classic fallback, resumed deadlines, temporary status failures, refusals, reduced motion, English/Turkish, 1920×1080, 1080×1920, 1366×768 and long recovery messages. It can run against the frontend development server without a database or hardware; set `PHOTOBOOTH_TEST_URL` to that server and run `npm --prefix .\frontend run e2e -- e2e/ai-colour-room.spec.ts`.

For the complete AI Edge flow, build the frontend and start this guarded mock server from the project root in a separate terminal. It migrates only `photobooth_test`, uses fresh test storage, replaces capture with the bundled sample and forces Mock regardless of configured keys:

```powershell
$env:PHOTOBOOTH_RUN_DB_TESTS = '1'
.\.venv\Scripts\python.exe .\backend\tests\serve_mock_booth.py
```

Then run the browser suite in another terminal:

```powershell
$env:PHOTOBOOTH_TEST_URL = 'http://127.0.0.1:8018'
$env:PHOTOBOOTH_AI_MOCK_E2E = '1'
npm --prefix .\frontend run e2e
```

Stop the test server with Ctrl+C when finished. The AI browser test otherwise skips by default, and physical Nikon tests remain opt-in.

## Time Machine

Migration `20261201_14` adds the enabled `time-machine` theme and a nullable year on saved jobs. Apply it with the booth stopped before starting the updated app. Existing effects keep a null year.

After consenting, choose **Time Machine** beside Astronaut and the other themes. The year interface appears only for Time Machine. Drag the slider, use its arrow keys or Home/End, or choose a decade shortcut. Verify the exact year appears above the slider and in the selected-theme summary. The range is 1920 through the current year, in one-year steps, starting at 1970. Switching themes and languages preserves the selection; changing a year does not start generation or use an attempt.

Choose **Create my AI photo**. Verify the waiting screen and saved gallery label include the year. Reload the session and revisit AI photography: the saved result keeps its year. Generate a second Time Machine result with a different year and confirm the two saved photos retain distinct labels. Classic, download, QR and print retain their existing behavior. Mock continues to return a labelled sample rather than a real era transformation.

The request requires an integer `year` for `theme_id: "time-machine"`, rejects years outside the range and rejects a year attached to another theme. Jobs store the selected year and a prompt with period-specific styling, photographic technique and identity-preservation instructions. Reusing a request ID with another year is rejected; retries of an unchanged request remain idempotent. Developer replay hashes already include the complete prompt, so different years produce different replay keys.

`tests/test_time_machine.py`, `tests/test_ai_jobs.py` and the Angular component tests cover these contracts. Run `npm --prefix .\frontend run e2e -- e2e/time-machine.spec.ts` against the guarded mock server above for mouse dragging, exact keyboard selection, desktop/mobile English/Turkish layouts, real queue completion and reload checks.

Time Machine directs the entire scene to the selected year, including the background's architecture, interiors, furniture, vehicles, technology and other visible objects. The shared identity instructions preserve the person's features without restricting edits to the person. Check that a new live generation adapts modern backgrounds, matches lighting and perspective, and keeps the face recognisable. Prompt changes apply to newly created jobs; saved results and existing jobs retain their original prompt snapshots. Automated checks verify prompt assembly and the Gemini request using fake transport; visual authenticity requires a live result.

## Previous-capture storage

Migration `20261202_15` adds an optional original-file reference. In developer mode, **Use previous capture** creates a test-session photo record and reuses the selected original JPEG. Check that repeated selections leave `data/originals` unchanged and that reused records do not appear as additional dropdown entries. Sample/imported photos and actual camera captures still save their own originals. Existing duplicate files are preserved.

Finish the source session, start another test session, and reuse its capture. Verify preview, direct download, Classic/AI processing, replay saving, phone QR and file printing use the original JPEG while keeping the new session's ownership and job IDs. A QR issued for the reused photo must become invalid if its test session is canceled, even when the source session is complete. Expiry of the dropdown's eligibility window must not break an already selected photo. Missing source files produce the normal missing-photo response. Keep referenced originals when manually managing storage.

## Retention and usage

The UI discloses [55 days of abuse-monitoring retention](https://aistudio.google.com/docs/usage-policies) and operator-managed local storage. The stateless `generateContent` endpoint does not create stored Interactions or maintain conversation history; it does not promise zero retention at Google. Uploaded working copies are prepared in memory, contain no EXIF/GPS, and are not written to disk. No originals are overwritten or deleted by the AI flow. The existing local retention policy remains in force.

`ai_usage` stores one count row per provider attempt: provider, model, timestamp, outcome and input/output token counts, associated with the job. It contains no photo bytes or prompts. Unknown outcomes conservatively count against the day cap. Session caps count all requested jobs, including failures; the daily cap counts both queued reservations and actual API attempts. PostgreSQL transaction locks serialize capacity checks across application processes. Interrupted or timed-out work is never automatically uploaded again. Explicit regeneration gets a fresh request ID and consumes another session slot.

Frames can be overlaid on matching AI print canvases in a future opt-in feature. Their existing photo windows and decorative artwork may cover faces or conflict with the generated background, so this implementation leaves AI JPEGs unframed.

## Diagnose provider failures

Provider rejections have separate English/Turkish notices for credentials, billing, invalid requests and unreadable responses. The worker records a fixed diagnostic category and HTTP status in the job's `detail` and the local server log. For example, `request_config; HTTP 400` identifies request configuration rejection. These diagnostics never retain Google's response prose, image data, prompts or key values, and uncertain failures are not automatically replayed.

After changing Python code, restart the server and refresh the booth page before retrying through the consent screen. A Windows environment-variable change also requires restarting the server; a process keeps the environment it inherited at launch. Existing failed attempts remain in the usage history and are not resent by a restart.
