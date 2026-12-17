# Blue baseline: proposed second-subject comparison

Status: source selected from the latest user attachment; approval of the exact test is pending. No new paid request, prompt edit or production change is authorized. The user agrees with the assessment and targeted refinements but explicitly wants unchanged-baseline evidence on a different subject before any wording change.

## Change only Image 1

Choose a single-person photograph depicting someone different from the baseline woman, with visibly different hairstyle and clothing. Prefer short/light or tied-back hair and a clearly non-blue garment such as rust, mustard or burgundy. A plain top without fastenings, glasses or straps makes invented buttons, eyewear and backpack details easy to detect. These are source-selection criteria, not additional model instructions or hardcoded production traits. Use a clear face and visible shoulder/chest region with roughly comparable frontal or three-quarter framing; avoid introducing a strong profile or group at the same time.

The previously supplied `IMG_20260416_191010.jpg` is a weaker choice for diagnosing reference contamination: its source already has glasses, light-blue collared clothing and backpack straps, all shared with Blue. It is a different subject, but preserving those details would not distinguish faithful source reconstruction from reference influence. The existing frame sample has tied-back hair and a blazer but also blue clothing, small facial coverage and a profile pose. Do not alter or crop an existing group or invent a new source-generation step to force a match. Request a suitable source photo from the user, then confirm the exact file before the paid test. No candidate has been silently selected.

## Hold everything else fixed

- Exact complete prompt: `docs/testing/crowd-blue-reference-candidate.prompt.txt`, unchanged; SHA-256 `149eed957344da1d1d7402d60bb8495243d103ddf584db90a1b99a799c568dd9`.
- Exact original Blue reference: `docs/testing/assets/crowd-portrait/blue-style-proposed.png`, SHA-256 `5e19b2215b4584f5ea37effbe71345246e97d798d981fab1f7fa6a0519d0c0bb`. Reuse the existing transmitted style JPEG `.tools/crowd-blue-reference-preview-20261217/style-input.jpg`, hash `4cf3b297fb353baf954ee88ad2cb0f7bdca404d655f314cc02a8e76ee902aed1`, so the actual Image 2 bytes remain identical.
- Existing Gemini adapter and model `gemini-nano-banana-2.1`, 2K, 2:3; existing source upload preparation and native result handling.
- Proposed budget after explicit approval of source and test: one request, no retries, no deployment. Do not create an attempt ledger or execute a generation runner before approval.
- No garment-fidelity, hair-boundary or background-colour edits, no new preprocessing or rendering system, no reference edits or extra model inputs. Teal and Density-only remain review benchmarks.

## Review the actual result

Compare the source, new result, retained woman baseline and Blue, with complete images and unretouched details where useful. Evaluate facial proportions, expression and hair identity; photographic richness and tonal depth; fine recognizable human scale rather than enlarged mosaic figures; substantial gathering and portrait prominence; and progression from dense to moderate to sparse people through irregular spacing. Inspect clothing type, colour, neckline, pattern, fastenings and accessories against the actual new source. Distinguish normal varied pedestrian clothing from a changed reconstructed garment or invented accessory.

If clothing contamination recurs, prioritize the previously proposed garment-source wording as the next correction for approval. Do not automatically edit or run a corrective test. Continue observing hair boundaries and plaza colour, but defer any additional instructions until cross-subject evidence justifies them. A second subject is an exploratory transfer check, not proof of general reliability.

The current prompt/Blue result remains the experimental baseline regardless of a pending test. Production Image 1 always remains the customer's captured photograph; neither test portrait may become a production default or a set of hardcoded traits. Production remains unchanged.

## Exact source selected

The user supplied `codex-clipboard-2c5ad389-6c01-4804-ae99-0cbee792df59.png`, preserved unchanged as `.tools/crowd-blue-second-source-proposal/proposed-source.png`. SHA-256: `9c5d1a384b1407e6170c818d0f6457bfc322225106b8af64008ccded376b5e4e`; dimensions: 1024 x 1536. It depicts short tousled light-brown hair and a plain burgundy crew-neck garment with no visible glasses, buttons or straps. This is a useful contrast to both the woman baseline and Blue. Use these traits for source-fidelity review only; do not append them to the generic prompt. Uploading/selecting this source is not treated as approval of a paid request: confirm one unchanged-baseline generation, no retries and no deployment. Earlier source-selection-pending statements above are historical.

## Explicit test approval received

The user approved one generation using this exact source, unchanged baseline prompt and Blue input, same model/2K/2:3, zero retries and no deployment. Only Image 1 changes. The ledger `.tools/crowd-blue-second-source-preview-20261217/attempt.json` consumes the approval on reservation or request. Earlier pending-approval statements are superseded.

## Approved experiment completed

Exactly one request completed at 2026-12-17T16:56:01.451342+00:00; zero retries and no deployment. Exact baseline prompt and transmitted Blue match; only Image 1 changed. Native output: 1696 x 2528. User visual review is pending. See [the result review](crowd-blue-second-source-review.md). The single-request budget is consumed; no further paid request or production change is authorized. Baseline remains unchanged and no proposed prompt refinement was applied.
