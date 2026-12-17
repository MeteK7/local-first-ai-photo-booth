# Nano Banana 3: conditional model-only comparison

Latest user decision: Nano Banana 3 is rejected as a significant regression. Preserve the 2.1 Blue baseline, not production accepted. See [the proposed Nano Banana Pro model-only test](crowd-pro-model-only-proposal.md), pending approval. No new paid request, OpenAI model, provider implementation or production change is authorized. Earlier independent-provider options are superseded by the user restriction.

Exactly one paid generation completed, with zero retries and no deployment. The woman was tested first as authorized. The conditional second-subject call was NOT made because the assistant screening did not find meaningful overall theme improvement. This is not a final visual judgment on the user's behalf; both the comparison and actual result are preserved for personal review. The second request is unspent, but must not execute under the failed visual gate without a new user decision.

## Controlled inputs and actual model

The exact complete prompt, original and uploaded source photograph, transmitted Blue JPEG, 2K request, 2:3 ratio and provider adapter match the retained 2.1 experiment. Only the requested model changed to `gemini-nano-banana-3`. The request endpoint is preserved in `woman/attempt.json` and Google's response reports `modelVersion: gemini-nano-banana-3`. Raw response metadata, image bytes and unmodified inputs are preserved; no model fallback or request retry occurred. Teal and Density-only were review references, not additional model inputs.

The native output is 1664 x 2496 rather than the previous model's 1696 x 2528. Both used the same 2K tier and 2:3 API setting. No resampling was added to equalize native dimensions; comparison boards resize the complete images proportionally for display only. There is no creative preprocessing, sharpening or retouching.

## Visual assessment against the saved baseline and all three ideals

| Dimension | Nano Banana 3 finding |
|---|---|
| Source face and expression | More natural likeness and smoother photographic shading than the 2.1 crowd result; facial features and expression are closer to the supplied woman. This is a local gain, not enough to qualify the overall theme. |
| Crowd construction and fine scale | Clothed individuals are visible across the garment and surrounding ground. Face/neck texture, however, reads as photographic skin with granular stippling; close-up eyes, lips and hair do not consistently resolve into identifiable clothed people. This weakens the core material requirement compared with the crowd construction of the retained baseline. |
| Blue benchmark | Keeps some richness and crowd colour variation but more strongly imports a blue buttoned outer garment. Blue's fine crowd treatment across the whole portrait is not reproduced consistently. |
| Teal benchmark | Teal retains a unified crowd portrait with rich depth and substantial gathering. The candidate retains a prominent chest gathering but shifts toward a realistic face/hair attached to a crowd garment, rather than the same coherent material across regions. |
| Density-only benchmark | The candidate has some looser lower dispersal, but the hair outline stays relatively hard against separate pedestrians. It does not demonstrate the benchmark's continuous irregular intermediate-density progression. The benchmark's small portrait framing is not the target. |
| Clothing/source fidelity | Source is a plain dark crew-neck sweater. The candidate introduces a blue outer layer with a front opening and conspicuous round buttons over a dark inner shirt. Compared with the 2.1 button-like clusters, this is more recognizable invented garment structure. Reference influence is plausible but its causal mechanism is not established by this single call. No borrowed glasses are visible. |
| Repetition and overall realism | Some lower crowd spacing has variation and garment figures have readable bodies; repeated orientations/rows persist. Increased face realism does not establish improved photographic realism of a portrait entirely constructed from people. |
| Background | Bright plaza has a mottled grey/off-white surface. This is not a clear demonstration of the clean neutral-white ground requested; it is not sufficient reason to approve another test. |

## Timing and estimated cost

- Network request through complete response: 74.68 seconds.
- End-to-end provider plus existing native JPEG handling: 75.05 seconds.
- Saved 2.1 woman's experiment: approximately 18.44 seconds from start/finish timestamps; this is a historical end-to-end measure, not a simultaneously timed control.
- Actual usage: 2,938 input tokens; 1,680 image-output tokens; 2,826 thinking tokens; zero text-output tokens reported.
- Estimated standard API cost: $0.004407 input + $0.050400 image + $0.021195 thinking = **$0.076002**, about 7.6 US cents. This is a token-rate estimate, not an invoice; excludes taxes/account-specific adjustments. No grounding/tools were requested.
- Actual total for this evaluation: one completed request, estimated **$0.076002**. No cost incurred for an unmade second-subject request.

Rates verified on 2026-12-17: input $1.50 / million tokens; image output $30 / million; text/thinking $7.50 / million. [Official Nano Banana 3 pricing](https://aistudio.google.com/docs/models/gemini-nano-banana-3#pricing).

## Outcome and preserved artifacts

Do not replace the retained 2.1 Blue baseline on this evidence. No second generation, prompt tuning, provider integration or global model change follows automatically. Stop this evaluation and present the actual image for the user's review. The lack of overall improvement in one sample is not proof of every capability or a permanent model ranking.

- `woman/new.jpg`: native review image; `provider-image.bin`: raw returned image; `provider-response.json`: complete response envelope with model version and usage.
- `woman/comparison.png`: unchanged source, saved 2.1 result, Nano Banana 3 result.
- `woman/references-comparison.png`: all three ideal references.
- `woman/face-hair-detail.png` and `woman/garment-detail.png`: unretouched native crops.
- `woman/attempt.json`: actual endpoint, model version, exact hashes, timings and usage.
- `woman-review-gate.json`: recorded stop decision; second case has no attempt ledger.

All ten protected files, including runtime/model configuration, other-theme shared provider paths, live reference/Lookbook, exact experimental prompt and Blue reference, remain unchanged. No production jobs or usage records were created, and production was not started or restarted. Both source photographs remain temporary tests, never production defaults.
