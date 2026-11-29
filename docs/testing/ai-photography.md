# AI photography verification

AI adds a single-photo path beside Classic. Capture, static frame rendering, local creative treatments, multi-photo compositions, QR tokens and printer adapters keep their existing implementations. The existing `ai_jobs` queue and `effect` result kind are extended; the migration preserves old local-preview results and links. Consent is bound to the selected original, current notice version and provider, so agreeing to a local Mock demonstration cannot authorize a later external upload.

## Configuration

1. Apply `20261129_12` with Alembic before running the new server. Only the isolated test database is migrated during automated verification.
2. For a local mock demonstration, set `PHOTOBOOTH_AI_PROVIDER=mock` and `PHOTOBOOTH_AI_MOCK_PREVIEW=1`; no key or internet is needed. The sample is explicitly labelled and is not an edit of the customer.
3. For live operation, use `PHOTOBOOTH_AI_PROVIDER=auto`, configure `PHOTOBOOTH_GEMINI_API_KEY` locally and restart. Use a billing-enabled project; never submit customer photos to unpaid services. No real API requests are made by tests.

The current default, `gemini-nano-banana-2.1`, supports 1K, 2K and 4K and the required 3:2 and 2:3 ratios. The [official image guide](https://aistudio.google.com/docs/image-generation?generate-content=true#aspect-ratios-and-image-size) lists 2K output at 2528 × 1696 or 1696 × 2528. 1K (1264 × 848 or 848 × 1264) is below our 300 dpi 6 × 4 inch targets; 4K increases cost without helping these print sizes. The model is configurable. REST uses `/v1/models/{model}:generateContent`, inline JPEG input and `generationConfig.imageConfig` for aspect ratio and output size. Google's default PNG output is accepted and normalized to the final print JPEG. No file upload, search grounding, conversation history or customer identifiers accompany the selected photo.

## Manual acceptance

- Capture an original, open each Classic frame collection and a creative treatment, then download and print as before.
- Choose AI. The selected original is displayed with the notice. The theme chooser and generation remain unavailable until the checkbox is selected and consent is continued.
- Review all five themes in English and Turkish. Changing language changes names and notices without making a generation request. Disable a theme through the CLI and confirm it disappears.
- Generate in both print orientations, including a Nikon image with rotated EXIF. Check the waiting state, exact result dimensions, 300 dpi, and recognisable identity with a consenting live test subject when the operator is ready to use the paid API.
- During generation return to Classic and confirm the original, frames and treatments remain usable. Return to AI to view completed results. Regenerate twice under the default limit; the fourth generation is blocked across every photo in the session. Saved AI results remain deliverable after reaching the cap.
- Confirm the selected AI version is used by direct download, phone QR and print. Selecting a different generated result must reset delivery controls to that result. A previously issued QR must keep serving its original selection until expiry.
- Remove the key or disconnect the internet. New AI requests must be disabled with an explanation, and Classic must continue to work.

## Automated coverage

Run the commands in the README. `tests/conftest.py` forces Mock, clears credential variables and blocks non-loopback HTTP transports. The Gemini REST contract is tested only with an in-memory fake transport; it cannot reach Google. New tests cover input metadata removal, proportional crop, EXIF-aware orientation, print resolution, consent and ownership, original preservation, persistent queue claims and recovery, idempotency, policy failures, retry limits, daily/session caps and reuse of QR/printing. Angular tests cover consent, waiting, fallback, locale changes, result selection and delivery. Existing suites continue to cover frames, creative preloading, capture and multi-photo delivery.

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

## Retention and usage

The UI discloses [55 days of abuse-monitoring retention](https://aistudio.google.com/docs/usage-policies) and operator-managed local storage. The stateless `generateContent` endpoint does not create stored Interactions or maintain conversation history; it does not promise zero retention at Google. Uploaded working copies are prepared in memory, contain no EXIF/GPS, and are not written to disk. No originals are overwritten or deleted by the AI flow. The existing local retention policy remains in force.

`ai_usage` stores one count row per provider attempt: provider, model, timestamp, outcome and input/output token counts, associated with the job. It contains no photo bytes or prompts. Unknown outcomes conservatively count against the day cap. Session caps count all requested jobs, including failures; the daily cap counts both queued reservations and actual API attempts. PostgreSQL transaction locks serialize capacity checks across application processes. Interrupted or timed-out work is never automatically uploaded again. Explicit regeneration gets a fresh request ID and consumes another session slot.

Frames can be overlaid on matching AI print canvases in a future opt-in feature. Their existing photo windows and decorative artwork may cover faces or conflict with the generated background, so this implementation leaves AI JPEGs unframed.

## Diagnose provider failures

Provider rejections have separate English/Turkish notices for credentials, billing, invalid requests and unreadable responses. The worker records a fixed diagnostic category and HTTP status in the job's `detail` and the local server log. For example, `request_config; HTTP 400` identifies request configuration rejection. These diagnostics never retain Google's response prose, image data, prompts or key values, and uncertain failures are not automatically replayed.

After changing Python code, restart the server and refresh the booth page before retrying through the consent screen. A Windows environment-variable change also requires restarting the server; a process keeps the environment it inherited at launch. Existing failed attempts remain in the usage history and are not resent by a restart.
