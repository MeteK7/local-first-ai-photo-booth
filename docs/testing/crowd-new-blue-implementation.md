# Crowd Portrait: new-blue implementation

Implemented after the user viewed the latest new-blue result and instructed "Go ahead and implement this." This selects the reviewed configuration for Crowd Portrait; initial visual observations and all prior experiment evidence remain preserved. No new image was generated during implementation.

## Resulting behaviour

- New Crowd Portrait jobs use the exact approved complete continuous-gathering prompt, including the two accepted refinements. UTF-8 prompt SHA-256: `5119f493913e261a7ffc992da9ed50da87e8fb9e101518583bce34d35f612e71`.
- Image 1 is always the selected actual customer capture, loaded by the existing job.original_id path and prepared with the existing upload_copy function. Neither test portrait nor its characteristics is a production default.
- Image 2 is the exact tested new blue reference JPEG, SHA-256 `9fbf7f85a8c11c85bb1d95a142b0a1d5a53dd2626896364ae79464ba17278f26`. The immutable bundled file matches the transmitted experiment bytes. No re-encoding or creative processing was added.
- Nano Banana 2.1 remains the shared model; generation size, ratio selection, consent, quota, worker, native download/QR and separate print derivative handling are unchanged.
- The Crowd catalog contains the complete prompt, so job creation does not append the obsolete Crowd identity/reference block or generic skin-preservation instructions. Other themes keep their existing prompt assembly.
- Old bundled references remain present. Existing jobs retain their original complete prompt, reference hash and model, and still use those saved inputs if processed/read/replayed. Historical analysis constants are retained but are not prepended to new complete Crowd prompts.
- No test output was installed as a default customer image. Lookbook/static illustrative artwork was not changed. Runtime needs only packaged assets, not `.tools` or temporary attachments.

## Code and assets

`backend/app/ai_theme_prompts.py` selects the new reference and exposes the packaged complete prompt. `backend/app/ai_photos.py` treats only Crowd's catalog text as complete. The existing worker already sends material-theme prompts without the standard identity prefix.

`backend/app/assets/ai-prompts/crowd-portrait-20261217.prompt.txt` holds the exact approved text. `backend/app/assets/ai-references/9fbf7f85a8c11c85bb1d95a142b0a1d5a53dd2626896364ae79464ba17278f26.jpg` holds the exact reference bytes.

Migration `20261218_30` updates only the Crowd catalog prompt, preserving enabled status and other theme metadata. `main.py` expects the matching revision. The migration is applied to the local operating `photobooth_dev` database. The backend was confirmed idle, stopped briefly, and restarted hidden with its original launch environment preserved; HTTP readiness now reports database/storage ready. No other service was stopped.

## Verification

- **343 offline backend tests passed**.
- **26 guarded PostgreSQL regressions passed**, covering Crowd requests/download/QR/cloud/printing and shared AI jobs, Limited Edition and Coffee Cup Adventure. Test setup blocks external AI requests and targets loopback photobooth_test.
- Request tests assert exact approved full text once, actual selected-source upload bytes, exact new reference bytes, unchanged configured model and 2K/native delivery behaviour.
- Asset tests pin approved prompt/reference hashes and confirm the old reference remains loadable for historical jobs.
- Local migration verification: other **11 theme rows unchanged**; all **90 existing job snapshots unchanged**; AI usage count unchanged; **zero generation requests**.
- Effective model remains `gemini-nano-banana-2.1`; rejected local renderer remains disabled; schema is `20261218_30`; live readiness is ready.

The pre-change catalog/job snapshot and verification report are preserved under `.tools/crowd-new-blue-integration-20261217/before.json` and `verification.json`; restart logs are alongside them. No API keys or runtime environment values were written to these reports. The original Blue working baseline, prior live reference, simplified-reference trial and other experiments remain archived.

## Limits

The user approved the actual new-blue configuration for implementation. This change does not claim that every visual shortcoming identified in its experiment has been solved or that reliability across arbitrary subjects is established. It introduces no new paid validation budget, model upgrade, provider, preprocessing, custom renderer or further prompt revision. Future experimental paid requests and visual changes require a new user decision.
