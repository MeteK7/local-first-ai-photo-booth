# Crowd Portrait: targeted Blue-reference proposal

Current user decision: retain the completed Blue-reference result and its exact prompt/reference as the new experimental baseline. See [the comparative review](crowd-blue-baseline-review.md). The result is improved but not ideal; no new generation, refinement implementation or production change is authorized. Historical pending-review statements below are superseded.

Status: the user explicitly approved the exact prompt and displayed Blue PNG for exactly one experimental generation, without retries or deployment. The sample woman is exclusively a temporary test input. In production Image 1 must always be the actual customer capture, without hardcoded sample identity or characteristics. This approval does not authorize changing the live production prompt or reference. Experiment ledger: `.tools/crowd-blue-reference-preview-20261217/attempt.json`. Both latest previews (`.tools/crowd-head-boundary-preview-20261217/new.jpg` and `.tools/crowd-user-photo-preview-20261217/new.jpg`) were rejected; their prompts, inputs, outputs and findings remain preserved. This proposal supersedes the previous append-only head/hair direction, not the working live configuration.

## Exact proposed inputs

- Image 1: `frontend/e2e/fixtures/fictional-customer.jpg`, the original woman's source photograph, SHA-256 `f5bc1153412993bb7ca5606d1684bdf9ae941db56e9f83c4d01577f5d3e9e396`.
- Image 2: [Blue proposed style reference](assets/crowd-portrait/blue-style-proposed.png), 1024 x 1536, SHA-256 `5e19b2215b4584f5ea37effbe71345246e97d798d981fab1f7fa6a0519d0c0bb`. This is the unchanged preserved copy of `C:/Users/MeteK/Downloads/Aerial Crowd Portrait in Blue.png`, visually matching the Blue panel in the user's attachment. The requested `.webp` filename was not found in Downloads, Desktop or Pictures. Approval should cover this displayed exact PNG, or the intended WebP must be supplied if different. Do not silently substitute an image based on filename alone.
- The Teal and Density-only images preserved as `reference-teal.png` and `reference-density.png` in `.tools/crowd-head-boundary-preview-20261217/` remain complementary review benchmarks, not additional model inputs. The Density-only benchmark informs spacing and neutral white ground, not its smaller portrait framing.
- Complete model text: [exact revised prompt](crowd-blue-reference-candidate.prompt.txt). Use this as the complete prompt; do not append the old reference roles or previous corrective additions. [Diff against the complete original live baseline](crowd-blue-reference-candidate.diff.txt).

## Targeted prompt review

The original crowd scene, identity preservation, thousands of people, material construction, high slightly oblique view, realism, clothing-based tones and print margins remain the starting point. There is no full-prompt simplification or new camera/framing mechanism.

1. Replace the ambiguous "somewhat more visible" request with the user's exact figure-scale paragraph. Put it in the existing figure-detail paragraph, replacing the overlapping two sentences there, so there is only one figure-scale instruction. Keep the sentence about clothing colours, spacing and density.
2. Replace "pale" with "neutral white" and explicitly give white ground precedence over the warm ground visible in Blue. Blue still guides photographic treatment, crowd population, fine figure scale, facial reconstruction, prominent composition and natural distribution.
3. Replace the generic dispersal sentence with the already requested continuous density progression; integrate it into the scene instead of appending context-dependent instructions about "existing" or "successful" image characteristics that the model cannot see. State photographic richness and substantial shoulder/chest gathering directly.
4. Expand source/style separation to prohibit Blue's identity, facial features, hairstyle, glasses, clothing, pose and composition transferring. Remove "preserve only" ambiguity. Image 1 remains the sole subject/composition source.
5. Replace "Never imitate any other real or famous person's likeness. Use an original fictional design" with "Do not introduce another person's likeness" while retaining the logo/celebrity/character exclusions. The old phrasing could conflict with faithful reconstruction of a real customer or imply inventing a subject. No source identity constraint is relaxed.

Some identity/material reminders remain intentionally: removing every repeated concept would be a broader rewrite. The apparent tension between recognizable people and fine facial detail is resolved by clarity rather than enlargement. The hypothesis that the previous visibility sentence caused coarse figures remains unproven.

## Proposed experiment, only after approval

One preview, no automatic retries, original woman's source, Blue as the actual second image, same Gemini adapter and model `gemini-nano-banana-2.1`, same 2K and 2:3 aspect ratio. Keep existing upload preparation and output handling; no custom renderer, geometric compensation, new preprocessing, additional inputs or architecture. Do not install the proposed reference in the live reference bundle or change the live hash/database prompt.

Compare the actual result against the source for identity, expression, hair, clothing, accessories, pose and framing; against the original live result for photographic richness and substantial shoulder/chest gathering; and against Blue, Teal and Density-only for fine figures, facial detail, population, portrait prominence, continuous irregular dispersal and white ground. Explicitly inspect for transferred glasses, male facial traits, hairstyle, blue clothing or pose. User visual review governs acceptance; no deployment follows automatically. Changing prompt and reference together does not isolate their individual effects or establish reliability from one image.

## Approved experiment completed

Exactly one request completed on 2026-12-17 at 16:37:42 UTC, with zero retries, using the exact approved prompt and Blue reference. Native output is 1696 x 2528; usage is 2,938 input tokens and 2,356 output/thought tokens. Evidence is preserved under `.tools/crowd-blue-reference-preview-20261217/`. All eight protected live/configuration/reference/Lookbook files match pre-request hashes. No deployment or production database writes occurred. The sample woman was used only by the isolated test runner. The one-request budget is consumed; no further request is authorized. User visual review is pending. Initial inspection still finds packed hair contours, coarse/repetitive facial figures and warm ground; deployment is not recommended on this evidence.
