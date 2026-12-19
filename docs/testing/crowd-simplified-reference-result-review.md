# Simplified reference: controlled reference-only comparison

Status: one user-directed experiment completed, zero retries, no deployment or production change. User personal visual review is pending. The supplied simplified image replaced Blue only for this isolated request. The retained best Blue working baseline and all original reference assets remain unchanged.

## Controls and actual generation

"Latest preferred prompt" was interpreted as the last approved complete continuous-gathering prompt with the two refinements. It is held byte-for-byte identical to the immediately preceding burgundy-subject Blue experiment, not reverted to the earlier woman baseline or camera-angle variant. The same original and transmitted burgundy source were reused; model `gemini-nano-banana-2.1`, 2K, 2:3 and existing provider/native-delivery workflow were unchanged. Only the style reference changed. Response modelVersion confirms the requested model; no retry or model fallback occurred.

- Prompt UTF-8 SHA-256: `5119f493913e261a7ffc992da9ed50da87e8fb9e101518583bce34d35f612e71`.
- Original source SHA-256: `9c5d1a384b1407e6170c818d0f6457bfc322225106b8af64008ccded376b5e4e`.
- Transmitted source JPEG SHA-256: `6d9d6e203e96596bc25dae5bdc2d9fe67b1e12d11d4ab59d7fd9a41b595c62c5`.
- Old transmitted Blue JPEG SHA-256: `4cf3b297fb353baf954ee88ad2cb0f7bdca404d655f314cc02a8e76ee902aed1`.
- New attachment original SHA-256: `a5f73c44928f4a06051fe74ea9353d36cf9a8dabc0c5e98ac6a7f77fca938778`.
- New transmitted style JPEG SHA-256: `8ff313228e69b382f1e671ec4106d2136a0901ba52494786648c0d212b7075b0`.

The new original was preserved unchanged and converted using the existing metadata-free JPEG upload_copy function, exactly as the prior Blue input was prepared. No creative reference edits, cropping, masks, enhancement or new preprocessing were introduced. The original Blue/Teal/Density-only images remain the three ideal review benchmarks. None besides the new reference was supplied as Image 2 in this request.

## Visual assessment for the user

| Criterion | Compared with same-prompt Blue control |
|---|---|
| Clothing/accessory contamination | Improvement: conspicuous dark strap-like bands are no longer apparent. Burgundy crew neckline broadly follows the source, without an obvious invented jacket, button row or eyewear. This is a local observation, not proof that all contamination is removed. |
| Facial accuracy and reconstruction | Identity is broadly recognizable, but facial figures become blockier rounded peach-coloured clusters. Fine eye/lip/skin-tone relationships and realistic individual anatomy do not approach the ideals. This is not a demonstrated fidelity gain. |
| Photographic richness and natural people | Dense facial/garment regions look more clumped and repetitive; fine human detail and natural crowd variation are weaker than the desired Blue/Teal treatment. Uniform aggregate shirt colour alone is not sufficient quality. |
| Head/hair density transition | Strong silhouette contour persists next to surrounding pedestrians. Extra people around the edge do not establish a continuous, irregular dense-to-moderate-to-sparse transition. Density-only remains superior for that characteristic. |
| Shoulders/chest | Substantial gathering and portrait prominence remain. The fringe loosens, but repeated rows and soft areas persist; it does not convincingly reproduce the organic population distribution of the three ideals. |
| Background | Warm/pink off-white ground persists despite the unchanged neutral-white wording. No post-generation correction was applied. |

Conclusion for this single experiment: **visible garment contamination appears reduced, but not without a quality tradeoff**. The requested combination of source fidelity and high photographic quality has not been demonstrated. Keep the best original Blue experimental baseline pending user judgment, rather than automatically promote the simplified reference. This comparison has one sample per condition with normal generation variation; it cannot establish statistical repeatability or definitively attribute every defect to the reference.

## Timing and evidence

Request through complete response: 31.077 seconds. Provider plus existing native handling: 31.471 seconds. Output: 1696 x 2528. Exact response/model/usage, raw image and native JPEG are preserved. No cost estimate or bill is inferred without current applicable rates.

Artifacts under `.tools/crowd-simplified-reference-preview-20261217/burgundy/`:

- `new.jpg`: native result; `provider-image.bin`: exact returned image; `provider-response.json`: model version and token usage envelope.
- `comparison.png`: source / latest same-prompt Blue control / new simplified-reference result.
- `control-blue-reference.jpg`: saved control reused without paying to regenerate it.
- `generation-references.png`: old Blue and new supplied reference, complete and proportionally resized.
- `references-comparison.png`: all three original ideal benchmarks.
- `review.html`: native-linked gallery with controls, result, both style inputs and all three ideals.
- `face-hair-detail.png` and `garment-detail.png`: unretouched native crops.
- `reference-original.png`: untouched user attachment; `style-input.jpg` and `reference-prepared.jpg`: exact new transmitted preparation.
- `prompt.txt`, `experiment-plan.json`, `attempt.json`: exact request content identities, scope, timing and observations.

Only display boards are proportionally resized. Full native images are not retouched or sharpened. All protected runtime/configuration/Lookbook/retained baseline/latest prompt files match pre-request hashes. Production's reference configuration and global model were not changed. No production jobs or usage rows, restart or deployment occurred. One-call allocation consumed; no further request is authorized by this experiment.

## Subsequent user decision

User requested reversion of this simplified-reference choice and a new-blue-reference-only test. This result is set aside, with all evidence/accounting preserved. See [the new-blue review](crowd-new-blue-reference-result-review.md). Production was never changed by this experiment.
