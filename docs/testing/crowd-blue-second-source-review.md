# Unchanged Blue baseline: second-source experiment

Latest user decision: Blue remains the best experimental baseline, not production approved. The second-subject result is partial improvement below the target. Garment fidelity alone cannot resolve the full quality gap. See [the proposed model-evaluation direction](crowd-model-evaluation-direction.md); no new paid generation, provider implementation or production change is authorized. Earlier garment-first recommendations are historical and superseded as the next paid step.

Exactly one approved Gemini request completed with zero retries and no deployment. Model: `gemini-nano-banana-2.1`; 2K, 2:3; native output 1696 x 2528. Usage: 2,938 input tokens, 2,413 output/thought tokens. The exact source attachment is preserved as original.png and the actual transmitted source as uploaded-source.jpg. The complete prompt and actual transmitted Blue JPEG match the retained woman baseline byte-for-byte after UTF-8 decoding of the prompt; only the source changed. No additional instructions describing the new subject were inserted.

The input, prompt, original/transmitted Blue, raw provider output, native JPEG and attempt ledger are preserved in `.tools/crowd-blue-second-source-preview-20261217/`. User visual review is pending. The one-request budget is consumed; no further request or deployment is authorized.

## Initial visual assessment, for user review

- Facial accuracy: the source person remains recognizable with short swept light-brown hair, light eyes and a similar smile. The result has heavier brow/eye and under-jaw shading. It does not copy Blue's glasses. Source identity transfer is promising rather than exact.
- Richness and figure scale: the photographic crowd treatment transfers to a different subject, maintaining a substantial gathering and finely populated face at normal viewing size. Close inspection still shows repeated heads/figures and orderly placement. Do not infer general reliability from two subjects.
- Density progression: the shoulders/lower torso show moderate-density people leading into sparse pedestrians. The hair remains described by ordered strand-following chains, with sharper face/side contours. Keep these as review findings; do not add hair instructions now.
- Clothing/accessories: burgundy colour and crew-neck shape are retained, without a blue denim collar. Nevertheless, two broad diagonal dark/pale bands across the shoulders/chest read as possible backpack straps that the plain source shirt does not have. Blue contains backpack straps. This discrepancy supports prioritizing source-garment/accessory fidelity, but one output cannot prove Blue caused the bands. Varied colours of individual pedestrians are not by themselves garment contamination.
- Background: warm off-white persists. Record it without adding further colour instructions under the current test direction.

## Next recommendation, not implemented

Prioritize the existing narrow garment-source correction for the user's next review, explicitly retaining the current instruction that accessories come from Image 1. It should specify garment type, colour, neckline, pattern and fastenings from the source, excluding any reference garment/accessory structure. Do not rewrite the full prompt, replace Blue or add hair/background instructions. The retained woman result, exact prompt and Blue remain the experimental baseline. This second result is not automatically accepted or rejected on the user's behalf.

## Verification and artifacts

All eight protected production/configuration/reference/Lookbook files match pre-request hashes. No production database jobs, usage rows or deployment were created. Production still uses each actual customer's capture; both source portraits are temporary experiments only.

`comparison.png`: full source, new result and Blue. `baseline-comparison.png`: retained woman baseline and second subject. `review-garment-detail.png`: unretouched native garment crop. Boards resize complete images proportionally for display only, without retouching or sharpening. The original new.jpg and provider-image.bin remain unchanged.
