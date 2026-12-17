# New blue reference: one controlled reference-only result

Subsequent user approval: after viewing this actual result the user instructed "Go ahead and implement this." The exact latest complete prompt and new blue JPEG are now integrated into Crowd Portrait. See [implementation and verification](crowd-new-blue-implementation.md). Earlier pending-review/no-installation statements below describe the experiment stage. No new image was generated for implementation.

Status: one generation completed, zero retries, no production change or deployment. User personal visual review pending. The simplified-reference experiment was set aside at the user's request, with all evidence/accounting preserved. The original Blue working baseline remains intact. This new attached blue image was supplied only for the new isolated test; it has not been installed into production or promoted as the accepted baseline.

## Controlled request

"Latest preferred prompt" is the last approved complete continuous-gathering prompt with two refinements, held identical to the previous same-subject Blue control. Same burgundy source, actual transmitted source JPEG, Nano Banana 2.1, 2K, 2:3, existing provider and output handling. Only Image 2 changed. Actual response modelVersion: `gemini-nano-banana-2.1`. No retries or model fallback.

- Prompt UTF-8 SHA-256: `5119f493913e261a7ffc992da9ed50da87e8fb9e101518583bce34d35f612e71`.
- Original source SHA-256: `9c5d1a384b1407e6170c818d0f6457bfc322225106b8af64008ccded376b5e4e`.
- Transmitted source JPEG SHA-256: `6d9d6e203e96596bc25dae5bdc2d9fe67b1e12d11d4ab59d7fd9a41b595c62c5`.
- Control transmitted Blue JPEG SHA-256: `4cf3b297fb353baf954ee88ad2cb0f7bdca404d655f314cc02a8e76ee902aed1`.
- New attachment SHA-256: `3cf8c5864cc8c253fec38ceac9238f66be9406bc1458c0fae989b88e398228e0`.
- New transmitted reference JPEG SHA-256: `9fbf7f85a8c11c85bb1d95a142b0a1d5a53dd2626896364ae79464ba17278f26`.

The supplied image is 831 x 1248. It was preserved unchanged and encoded with existing upload_copy settings; no upscaling, cropping, masking, colour correction or reference retouching was added. Reference resolution/content differ as supplied; only the requested generation settings are identical. This is one stochastic sample, not proof that one changed reference attribute alone caused a particular visual difference.

## Visual assessment

| Dimension | Finding |
|---|---|
| Garment/accessory transfer | Conspicuous strap-like bands from the original Blue control are no longer apparent. The plain burgundy crew-neck top is retained without a visible blue jacket opening, borrowed button row or eyewear. This is a local improvement. |
| Facial source fidelity | Significant concern: darker-looking eyes/hair, warmer skin, stronger brows and heavier jaw/facial shading depart from the source. The facial proportions/appearance move toward the new reference subject. Possible reference identity transfer outweighs the reduced garment transfer; mechanism is not proven from this single result. |
| Photographic richness | Finer grain and crowd-colour variation than the set-aside simplified output, but dense facial people still have repetitive granular forms. Richer texture is not proof of consistently realistic clothed people. |
| Human construction | Individual people are visible in hair and garment, while dense face anatomy remains highly repetitive. It does not yet match Blue/Teal's balanced fine detail and believable variation across the full likeness. |
| Population/composition | Substantial gathering and prominent portrait remain; no deliberate crowd or bust-size reduction was made. |
| Density transition | Top fringe and lower dispersal are present, but strong head/hair/face contours remain against nearby pedestrians. Density-only's connected irregular progression is not established around the whole portrait. |
| Ground | More neutral/cool pale grey than the warm original Blue control; a local improvement, not a complete quality solution. |

Conclusion for review: **garment contamination appears lower, but source facial fidelity is worse**. The combined goal of reduced contamination without sacrificing overall quality is not demonstrated. Do not replace the best original Blue baseline or infer production acceptance. The user's personal visual judgment governs the outcome.

## Timing and artifacts

Complete request/response: 18.825 seconds. Provider plus existing native handling: 19.263 seconds. Native output: 1696 x 2528. The exact response envelope and usage are retained; no unverified billing estimate is presented.

Under `.tools/crowd-new-blue-reference-preview-20261217/burgundy/`:

- `new.jpg`: full-resolution native result; `provider-image.bin`: exact returned image; `provider-response.json`: model and usage response.
- `comparison.png`: unchanged source / same-prompt original Blue control / new-blue result.
- `generation-references.png`: complete old Blue and new blue inputs for comparison.
- `reference-history-comparison.png`: original Blue result / set-aside simplified result / current new-blue result, same source and prompt throughout.
- `references-comparison.png`: the three original ideal benchmarks, unchanged. Original Blue remains an ideal benchmark; the new reference does not silently replace it in the acceptance standard.
- `review.html`: native-linked gallery including sources, all results, both generation references and the three ideals.
- `face-hair-detail.png`, `garment-detail.png`: unretouched native crops.
- `reference-original.png`, `reference-prepared.jpg`, `style-input.jpg`: supplied original and exact standard prepared/transmitted copy.
- `prompt.txt`, `experiment-plan.json`, `attempt.json`: preserved prompt, scope, hashes, accounting and observations.

Only boards are proportionally resized for display. No native image was retouched, enhanced or sharpened. Control images were reused without new paid calls.

## Reversion and production preservation

The simplified reference/result is marked reverted by the user, not erased. No production reference had been changed, so no live rollback was needed. Global model remains Nano Banana 2.1; all protected runtime/configuration/reference/Lookbook/baseline/latest-prompt files match pre-request hashes. No production jobs, usage rows, restart or deployment occurred. One new request allocation is consumed; no further paid request is authorized.
