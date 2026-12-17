# Nano Banana Pro: proposed single model-only experiment

Latest user decision: retain Nano Banana 2.1 for all AI themes and the best Blue result as working experimental baseline. Further Pro/model-switch work is cancelled; the earlier one Pro request had already completed and remains preserved. No paid requests, prompt/reference installation, production changes or deployment authorized. See [the current prompt/reference strategy](crowd-2-1-prompt-reference-strategy.md). Earlier model-switch recommendations below are historical.

Status: proposal for approval, no paid request authorized. Nano Banana 3 was explicitly rejected as a significant regression; preserve its complete evidence and failed second-call gate. The exact Nano Banana 2.1 Blue configuration remains the best experimental baseline, not final accepted and not production approved.

## Has Pro been evaluated?

No Pro execution was found in 38 preserved crowd JSON records or the stored provider-attempt history. The records identify Nano Banana 2.1 and Nano Banana 3, plus the rejected local renderer; database Gemini attempts identify only Nano Banana 2.1. A source/document search also found no preserved Pro run. This is a statement about available project evidence, not proof that no undocumented external test ever occurred.

## Availability and compatibility, checked 2026-12-17

A read-only GET to `https://generativelanguage.googleapis.com/v1/models/gemini-3-pro-image` with the configured Gemini account returned HTTP 200 and:

- Name: `models/gemini-3-pro-image`.
- Display name: `Nano Banana Pro`.
- Version: `3.0`.
- Supported methods: `generateContent`, `countTokens`, `batchGenerateContent`.

The exact proposed identifier is `gemini-3-pro-image`; do not substitute `gemini-nano-banana-3` or silently fall back to another identifier. Model metadata visibility is verified; a successful paid image generation under this account has not yet been tested. No generation request was made to verify availability.

[Official model documentation](https://aistudio.google.com/docs/models/gemini-3-pro-image) documents text/image inputs and image output. The [resolution table](https://aistudio.google.com/docs/image-generation) lists 2K at 2:3 as 1696 x 2528, matching the retained 2.1 result's native size. The existing request already passes text, two inline JPEGs, responseModalities IMAGE and imageConfig aspectRatio/imageSize. This supports using the existing adapter without a new provider or generation stage. The paid test itself will verify actual response compatibility; do not claim runtime success based only on metadata. Pro's marketing claims are not evidence of quality on this particular theme.

## Exact proposed request

One paid generation, original woman only, no retries and no deployment. Change only the model. No second subject is included in this proposed budget.

- Model: `gemini-3-pro-image`, using the existing Gemini adapter and `/v1/models/gemini-3-pro-image:generateContent` endpoint. Do not edit the global PHOTOBOOTH_AI_MODEL or Settings default.
- Prompt: exact retained `docs/testing/crowd-blue-reference-candidate.prompt.txt`, or its preserved identical text `.tools/crowd-blue-reference-preview-20261217/prompt.txt`. SHA-256 of transmitted UTF-8 text: `149eed957344da1d1d7402d60bb8495243d103ddf584db90a1b99a799c568dd9`.
- Image 1: original woman, temporary test only. Original source SHA-256 `f5bc1153412993bb7ca5606d1684bdf9ae941db56e9f83c4d01577f5d3e9e396`. Reuse the exact transmitted baseline JPEG `uploaded-source.jpg`, hash `e5068017317dbba59ce514fbfa2275d930770995751cf6d6fe49ef0850c4e7c1`.
- Image 2: exact transmitted Blue style JPEG `style-input.jpg`, hash `4cf3b297fb353baf954ee88ad2cb0f7bdca404d655f314cc02a8e76ee902aed1`, from the same baseline directory. No Teal or Density-only model inputs; both remain visual acceptance benchmarks alongside Blue.
- Settings: 2K, 2:3, same native output handling and existing workflow. No prompt correction, garment addition or camera-angle-fix prompt. The later failed camera-angle validation is preserved but is not this comparison's baseline.
- No masks, guides, reference editing, preprocessing, custom rendering, layered generation, external provider or OpenAI model.

No execution runner, attempt reservation or production change has been made for this proposal.

## Estimated cost

Published standard rates: input $2 per million tokens; image output $120 per million, with a 2K image using 1,120 output tokens (approximately $0.1344); text/thinking output $12 per million. [Official pricing](https://aistudio.google.com/docs/models/gemini-3-pro-image#pricing).

Input is likely a few tenths of a cent for this prompt and two images. Each 1,000 thinking/text output tokens adds $0.012. Approximately $0.15-$0.20 is a planning estimate for one successful image with moderate thinking, not a fixed price or billing ceiling. Actual thinking may take total cost above that range. Do not present the $0.134 image component as the complete cost. Record actual usage, elapsed time and the final token-rate estimate if the experiment is approved. No search or tools would be requested. A failure or timeout must not trigger a retry.

## Acceptance and reporting

Compare the full result and unretouched native details with the saved 2.1 Blue woman result, original live historical result, rejected Nano Banana 3 output and all three ideals (Blue, Teal and Density-only).

The entire likeness, including face, eyes, lips, hair, clothing and accessories, must read as an enormous gathering of individual clothed people. A realistic photographed face with granular texture or continuous photographic hair is a regression, even if resemblance improves. Assess human anatomy/scale, photographic richness, tonal depth, crowd population and prominence, source facial reconstruction/expression/head orientation, exact garment/accessory fidelity and continuous dense-to-moderate-to-sparse spacing around the entire portrait. Reject a hard outline with unrelated background pedestrians, packed contour rows, halos, repetitive figures and artificial fading. Evaluate white ground and lower dispersal without borrowing Density-only's smaller framing.

A garment-only or facial-resemblance improvement does not pass the overall standard. Do not declare production acceptance automatically. Present the actual result, timing and estimated cost for the user's personal review; stop after the single authorized image. Further subjects, prompt changes or deployment would require a separate decision.

Production and all other AI themes remain unchanged. Neither test subject may become a hardcoded production source or set of traits.

## Exact proposed test approved

User explicitly approved the single original-woman Pro generation exactly as proposed, unchanged prompt/Blue/source/2K/2:3, changing only model. No retries, deployment or production/other-theme changes. Ledger `.tools/crowd-pro-comparison-20261217/woman/attempt.json` consumes the approval when reserved/requested. Earlier proposal-only statements are historical.

## Approved single experiment completed

Exactly one request completed, zero retries, response modelVersion gemini-3-pro-image, native 1696 x 2528. Request time 20.454 seconds; estimated total cost $0.141832 including unspecified candidate output at text rate. See [the review report](crowd-pro-comparison-review.md) and `.tools/crowd-pro-comparison-20261217/woman/review.html`. User visual review is pending. One-call allocation consumed; no further generation or deployment authorized. Production, other themes and exact baseline unchanged.
