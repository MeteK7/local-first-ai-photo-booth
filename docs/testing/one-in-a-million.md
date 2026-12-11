# One in a Million / Milyonda Bir

Theme ID: `one-in-a-million`. The existing AI consent, single captured input (including a group photo), queue, quotas, timeout, retry rules, provider selection, saved-results gallery, print, LAN QR and Drive QR paths are reused. The theme appears first in the existing Lookbook. Existing themes keep their prompts and 2K/print-size output policy.

## Prompt and processing

The complete editing prompt is in `backend/app/prompts/one_in_a_million.txt`; migration `20261211_19` stores an immutable copy as the initial editable template configuration. `backend/app/crowd_portrait.py` supplies a theme-specific identity prefix and prompt version. It preserves every subject without the generic natural-skin instruction, which conflicts with faces made entirely from people.

The prompt specifies a 45–60 degree downward oblique aerial camera and an anamorphic ground layout calibrated to that viewpoint. A few thousand people, roughly 24–40 output pixels tall, must have separate heads, torsos, limbs, clothing and shadows. Facial features must also be people. No literal face, photographic substrate, texture overlay, tiled mosaic, top-down-only shot, tilt-shift blur or giant person surrounded by a crowd. Figure readability takes precedence over inflating the population to a literal million. Group identities and relative positions must be retained.

Only this theme requests `imageSize: 4K` from the configured model, using the customer's existing 3:2 or 2:3 print orientation. The current Nano Banana 2.1 provider supports 4K; see [official image generation documentation](https://aistudio.google.com/docs/image-generation). No provider/model switch or new network endpoint is introduced. Higher resolution may increase generation time and provider cost; existing timeouts and attempt limits remain enforced.

The source uses the existing EXIF-aware metadata-free upload copy. Generated images must meet at least 3840 × 2560 landscape or 2560 × 3840 portrait; undersized results are rejected rather than upscaled. The largest native exact-ratio crop is retained, with no downsampling to 1800-pixel print size, no added grain, smoothing or artificial sharpening, JPEG quality 95, 4:4:4 chroma and 300 dpi. Existing byte/pixel bounds and metadata stripping apply. The same high-resolution saved asset reaches download, QR and the printer; the printer scales it to the configured paper. Other themes remain unchanged.

The 4K choice and prompt are snapshotted into each job, including replay identity. Mock generation creates a labelled high-resolution sample; it does not simulate visual success or contact a provider. The local fictional Lookbook example is illustrative and was generated with the built-in image tool, not by uploading a customer photograph. Its provenance/prompt is recorded in `frontend/src/assets/ai-examples/README.md`.

## Validation and practical limits

Automated tests verify prompt isolation, migration/catalog names, native resolution, EXIF orientations, no silent upscaling, source preservation and exact saved-byte delivery through print and LAN QR mocks. These do not measure likeness, camera angle or count/legibility of human figures. The illustrative sample is visually reviewed, but live Gemini consistency has not been established by these software tests. No live Gemini calls or customer uploads are made during automated tests.

Before declaring production visual consistency, test the configured provider with consented single-person and 2–4-person group samples in both orientations: light/dark skin and clothing, curly/straight hair, glasses, smiles and neutral expressions, varied backgrounds and edge subjects. Inspect each full frame, 100% digital crop and actual 4×6 print. Require all identities/positions to remain recognizable; identifiable complete people across face/hair/clothing; obvious oblique viewpoint; and no underlying smooth portrait or texture blending. Reject a visual result that fails the double reading. Use the existing customer regeneration control within its quota; do not automatically spend additional provider calls on unvalidated semantic retries. Physical paper size limits close-detail visibility even when the digital master is sharp.

## Deploy

Apply `python -m alembic -c backend/alembic.ini upgrade head` with the booth idle, rebuild the frontend, and restart. The migration adds only this theme row. It leaves existing theme rows, customer originals, AI jobs and results intact. The readiness schema revision is updated to match. The configured model must support 4K; an incompatible operator-configured model fails explicitly rather than silently downgrading the effect.
