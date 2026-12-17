# Local Crowd Portrait experiment — rejected and preserved

## Current status: disabled after customer visual review

On **2026-12-17 (Europe/Istanbul)** the user rejected the delivered local-renderer results as a significant visual regression. The portraits are washed out, facial details lack definition, and the figures read as speckles or stippling rather than a photorealistic gathering. The reviewed files are `data/ai-generated/3e6160f9-9379-4d85-93ba-fec594d81a8f.jpg` and `data/ai-generated/4a6bd94b-9d1e-4791-ae03-a5c92718a5f4.jpg`.

The operating booth has been rolled back to the original reference-assisted Gemini workflow with `PHOTOBOOTH_CROWD_LOCAL_RENDERER=0`. The previous generative Lookbook image is restored. Live readiness, external processing and the exact restored sample were verified without requesting a generation; the report is `.tools/crowd-generative-rollback-verification.json`. The original catalog prompt and style reference remain unchanged.

**This experiment is frozen. Do not develop or enable it unless the user explicitly reopens the work.** Code, assets, model files, generated outputs and evidence are preserved. The installation commands below are historical reproduction instructions, not a recommendation to activate the renderer.

The earlier visual claims and technical measurements below are retained as an experiment record. They did not establish customer visual acceptance. Geometric accuracy, visibility metrics, tone correlation and passing delivery tests failed to predict the actual photographic quality. Further Crowd Portrait work follows [the generative recommendation](crowd-generative-next-step.md) and requires personal user approval of actual images before deployment.

## Historical implementation record

The opt-in `PHOTOBOOTH_CROWD_LOCAL_RENDERER=1` replaces free-form image generation for new Crowd Portrait jobs with a controlled local renderer. Other AI themes, explicit Mock demonstrations and developer replay/simulation retain their existing behavior. Older saved results and reference snapshots remain readable.

## Renderer

Twenty-four fictional photographic human assets were created with the built-in ImageGen tool. Their exact prompt, grid and provenance are in `backend/app/assets/crowd-people/manifest.json`. The genuinely transparent atlas is checksum-pinned. Heads, hands and shoes are protected while clothing colours are fitted with their photographic shading and texture retained.

The source remains the 2D identity target. Uniform fitting and inverse camera projection preserve its composition, facial proportions, expression and head angle. The camera stays 55° above the ground. All feet share one level plane; there is no face-shaped terrain. Near/far figure scale variation stays below 5%. Irregular positions, different orientations, short shadows and scattered surrounding people provide the gathering. Source pixels measure colour targets but are never pasted beneath people or onto the ground.

The locally installed, Apache-2.0 U²-Net human model separates the subjects from their background, with OpenCV GrabCut boundary refinement and protected central facial regions. Clothing fitting minimizes error against the rendered low-frequency image and retains the best iteration. It does not deform finished people to correct the face.

This is a photographic mosaic with finite detail: small faces, occlusion/profile views, large groups, thin accessories and complex foreground boundaries can lose detail. The library reuses 24 figures with independent clothing colours. Tonal compression leaves visible ground between people. Facial-tone correlation is an engineering diagnostic, not a biometric recognition score or a guarantee for arbitrary photographs.

## Jobs and delivery

Local jobs record provider `local-crowd`, `sends_photo=false`, model/prompt version `crowd-photo-v1`, no external style reference and 4K output. The worker does not probe Gemini, upload the original or make an image-generation request. Its usage record has no provider tokens and does not consume the external-call allowance. Existing creation limits still apply.

The AI entry retains the existing global catalog configuration and consent flow. The card labels local processing in English and Turkish. Digital download and QR/Drive delivery retain 3392 × 5056 or 5056 × 3392 masters; printing uses the existing 1200 × 1800 or 1800 × 1200, 300 dpi derivative. Originals stay intact. Cloud delivery continues to require the existing separate user action.

The flag defaults off for installations without the model. Disabling it restores the prior reference-assisted path for future jobs, while saved local results stay accessible. No schema migration is needed.

## Historical engineering verification — not visual acceptance

Six cases covered fictional solo, couple and four-person sources in portrait and landscape. The implementation review initially judged the geometry and figure detail sufficient; the user's subsequent review rejected the actual visual quality. Approximately 10,000–34,500 figures form each scene. Over 90% retain more than 60% of their body pixels; median visibility is 80–83%. Scale ratios are below 1.045. Facial-region low-frequency tone correlations range from 0.887 to 0.986. These sample-specific engineering measurements did not establish photographic realism, recognizable facial detail or readable people at normal viewing size.

Exact-code fingerprints, metrics and previews are under `.tools/photo-crowd-backend/`; `acceptance.json` records the six cases. The real queue/delivery smoke check, with blocked external HTTP and isolated `photobooth_test` storage, completes with a zero live-call allowance and verifies idempotency, original preservation, preview/download identity, native dimensions and the print derivative. Its report is `.tools/local-crowd-job-check/result.json`.

Backend regressions cover provider selection, no external probe/upload, full original input, native/print delivery, old references, external-call quotas, localization and developer modes. Frontend unit checks cover the bilingual badge and photo workflow. Eight headless layout checks cover both languages at 1920 × 1080, 1366 × 768, 1080 × 1920 and 390 × 844. The production build passes with an initial-bundle warning (632.40 kB against 550 kB).

No additional Gemini generations were used. One separate built-in ImageGen call produced the fictional human atlas.

## Historical installation and rollback instructions

```powershell
.\.venv\Scripts\python.exe scripts/setup_crowd_assets.py
# Set PHOTOBOOTH_CROWD_LOCAL_RENDERER=1 in the local .env.
npm --prefix frontend run build
# Restart the idle booth through scripts/start.ps1.
```

The 176 MB model lives under `data/models/`, outside source control. It is checksum-verified before loading and never downloaded during a customer job. Source and Apache attribution accompany the code under `backend/app/assets/`.

To roll back, set `PHOTOBOOTH_CROWD_LOCAL_RENDERER=0` and restart while no customer/capture/AI/print work is active. Saved masters, originals and print derivatives remain intact. The previous illustrative card is preserved at `.tools/crowd-before-local-lookbook.webp`.

## Historical deployment — subsequently rolled back

Previously enabled on the operating booth on **2026-12-17, Europe/Istanbul**, then disabled following the user's visual rejection that day. The original activation guard confirmed zero unexpired customer sessions and zero pending AI, print or creative work. Expired saved customer sessions and all original/result files were preserved. The local flag was enabled and the server restarted through `scripts/start.ps1`; the new worker reached readiness successfully. The database remained at `20261214_29`; this renderer required no migration.

The real running booth completed marked fictional QA jobs, with final verification job `4a6bd94b-9d1e-4791-ae03-a5c92718a5f4`, using provider `local-crowd` and model `crowd-photo-v1`. Its preview and download match the 3392 × 5056 master, its print derivative is 1200 × 1800 at 300 dpi, and the original is intact. Reusing the request ID returns the same job. Both repeated renders produced the same delivered image hash. The usage records have zero external-generation calls. Both QA sessions were finished and excluded from normal customer reporting.

An Edge check against the live server verified the actual saved-result gallery after the entire 4K image decoded, matching download ID, the current photographic Lookbook sample and the local-processing badge in both languages. Navigating to the Lookbook and switching language made no generation requests. The live report is `.tools/local-crowd-live-verification.json`; screenshots are `.tools/local-crowd-live-gallery.png`, `.tools/local-crowd-live-lookbook-en.png` and `.tools/local-crowd-live-lookbook-tr.png`. The exact delivered master and preview are retained as `.tools/local-crowd-live-master.jpg` and `.tools/local-crowd-live-preview.jpg`.

Regression validation: 65 backend checks passed across the focused suites after correcting the external-call count to exclude local records; 41 frontend component checks and eight bilingual headless layouts passed. A real full-render queue smoke check also passed with every external request blocked. One earlier overlapping test-app startup canceled a test-only smoke session; rerunning the smoke check alone completed successfully. Physical printer spooling and cloud uploading were not initiated during release verification; the existing derivative/asset-selection paths were checked instead.
