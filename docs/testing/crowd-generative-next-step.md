# Crowd Portrait: revised prompt and reference proposal

Latest user decision: retain Nano Banana 2.1 for all AI themes and the best Blue result as working experimental baseline. Further Pro/model-switch work is cancelled; the earlier one Pro request had already completed and remains preserved. No paid requests, prompt/reference installation, production changes or deployment authorized. See [the current prompt/reference strategy](crowd-2-1-prompt-reference-strategy.md). Earlier model-switch recommendations below are historical.

Latest user decision: Blue remains the best experimental baseline, not production approved. The second-subject result is partial improvement below the target. Garment fidelity alone cannot resolve the full quality gap. See [the proposed model-evaluation direction](crowd-model-evaluation-direction.md); no new paid generation, provider implementation or production change is authorized. Earlier garment-first recommendations are historical and superseded as the next paid step.

Current user decision: retain the completed Blue-reference result and its exact prompt/reference as the new experimental baseline. See [the comparative review](crowd-blue-baseline-review.md). The result is improved but not ideal; no new generation, refinement implementation or production change is authorized. Historical pending-review statements below are superseded.

## Current proposal: targeted wording correction and Blue as actual generation reference

The latest user request supersedes the append-only direction below. Both latest head-boundary and user-photo previews are rejected. See [the exact Blue-reference proposal](crowd-blue-reference-proposal.md) and [complete proposed prompt](crowd-blue-reference-candidate.prompt.txt). The original woman is Image 1; Blue is proposed as actual Image 2, with Teal and Density-only retained for visual review. Live implementation remains unchanged. No new paid request or deployment is authorized. Earlier directions below are historical.

## Historical direction: original baseline plus targeted head/hair boundary addition

The user rejected the simplified-prompt result too. The original live result is considerably better, especially its substantial, realistic shoulder/chest gathering and natural lower dispersal. Simplicity means avoiding unnecessary engineering, not reducing visual richness, composition, crowd population or facial detail. All earlier full-rewrite and simplification recommendations below are historical and superseded.

Return to the exact original live generation configuration: original identity prefix, catalog scene, reference-role wording and bundled reference `bb63af9cb0fe99e6b3c73c8943717eba72125effe1306ebe01b07544cdc227a9`, keeping the same source/model/2K/ratio when a test is separately approved. Do not replace that reference with the newer frontal input in the next proposal. Both male images inform the desired boundary treatment and photographic quality during review; the original reference configuration remains the generation baseline. The existing live implementation stays unchanged.

The only proposed change is to append [this targeted addition](crowd-head-boundary-addition.prompt.txt) after the original combined prompt. It preserves photographic richness, crowd density, composition and shoulder/chest dispersal while extending that transition to the top and sides of the head and hair. It explicitly retains the substantial gathering and fine facial detail. No whole-prompt rewrite, reframing change, figure-count reduction, new model, processing stage or architecture is proposed. This is for review only; there is no authorization for a paid request or deployment, and a wording addition cannot guarantee that unrelated characteristics will remain unchanged in a stochastic generation.

## Historical simplified prompt preview — rejected by user

The user explicitly approved one new paid generation using the simplified prompt, identical source/reference/model/resolution/aspect ratio, without retries or deployment. That separately authorized attempt completed on 2026-12-17 at 13:33 Europe/Istanbul. There was exactly one Gemini HTTP request, zero retries, with `gemini-nano-banana-2.1`, 2K, 2:3 and a 1696 × 2528 native image. The recorded usage is 2,463 input tokens and 2,751 output/thought tokens. The sole new authorization is now consumed; no further paid generation or deployment is approved.

Evidence is preserved under `.tools/crowd-simple-preview-20261217/`: `attempt.json`, the exact `prompt.txt`, original, prepared style JPEG, previous result, raw provider image and native `new.jpg`. Assertions verified identical source/uploaded-source/reference hashes and model against the preceding preview. The existing provider adapter and native normalization were reused, without database, runtime configuration or architectural changes. Protected live files were unchanged. Approval review initially rejected the call because AGENTS.md still described the older exhausted budget; after recording the user's later explicit separate authorization and verifying no request had been made, the same bounded action was approved. This caused no additional generation.

`results-comparison.png` shows the previous live result, rejected detailed-prompt result and new simplified-prompt result. `references-comparison.png` shows the original source and both desired male benchmarks. `review-board.png` combines these into two rows. Complete images are resized proportionally, with no enhancement or retouching.

Initial assistant observation: framing allows more lower-edge space and some dispersal, but repeated facial figures and packed portions of the hair boundary persist. The user subsequently rejected it and stated that the original live result remains considerably better. Preserve it as failed experiment evidence. Keep the previous live implementation unchanged.

## Historical simplification recommendation — superseded

The user has reviewed and **rejected** the new result. The previous result has more natural crowd distribution, especially the shoulders and lower dispersal. Neither replaces the male images as the desired visual benchmark. Keep the previous live implementation unchanged. No additional paid generation is authorized.

The tested prompt called Image 1 the sole source of both "identity and composition," required preserving pose and relative position, and said to replace "only" the background. Those instructions may encourage tracing a bounded human cutout. Its many detailed requirements may also push a uniform fill that prioritizes feature coverage over the reference's crowd appearance. These are plausible explanations consistent with the result, not proven causes: the last single trial changed prompt and reference together, and generation varies.

The simplest next proposal is **prompt-only simplification**, retaining the same woman's original and frontal male style reference, same configured model, 2K and portrait ratio. Both male images remain visual benchmarks. Use [the shorter draft](crowd-generative-simple.prompt.txt) as the complete experiment prompt, without appending the old identity/composition/reference wording. It separates identity and head orientation from framing and outer boundaries, then asks positively for the reference's natural crowd appearance. Do not relax identity-defining facial proportions or head orientation when freeing the crowd fringe and body outline. Keep existing generation and delivery code unchanged.

Do not swap references or add more references in the same next test: changing only the prompt makes the comparison easier to interpret. If a later prompt-only preview is authorized, compare it with both the previous and rejected results and with the male benchmarks. One image would still be exploratory, not proof of reliability. This draft is for review only; no call, deployment or architectural change follows from it.

## Historical approved experiment and outcome

Status: **one paid preview authorized on 2026-12-17; deployment not authorized**. The user approved the prompt and reference strategy with one refinement: gradual density falloff around the entire silhouette, including the head top/sides, hair, facial profile and shoulders, through people spacing/distribution rather than blur or fading, without compressed perimeter rows or abrupt boundaries. Exactly one attempt is authorized, with no automatic retries. This supersedes the earlier proposal that used the woman's result as the visual target. The restored live configuration remains unchanged.

## Authorized preview completed — rejected by user

One Gemini request completed on 2026-12-17 at 03:05 Europe/Istanbul using `gemini-nano-banana-2.1`, 2K, 2:3. Native output is 1696 × 2528. Exactly one HTTP request was recorded and no retries occurred; the one-preview authorization is exhausted. Usage reported 2,745 input tokens and 2,748 output/thought tokens. This isolated review uses the existing provider adapter and native-master normalization; it does not create production jobs or usage rows. The separate attempt ledger is `.tools/crowd-approved-preview-20261217/attempt.json`.

That directory preserves the exact prompt, original, uploaded style JPEG, previous result, exact provider response (`provider-image.bin`), native master (`new.jpg`) and labeled `comparison.png`. Input/output hashes and tokens are recorded in the ledger. Source and reference use the existing metadata-free JPEG preparation. The comparison resizes complete images proportionally, with no enhancement or retouching. The production environment, live prompt constants and Lookbook asset were unchanged; there was no database modification or deployment.

Initial assistant inspection: recognizable portrait and visible surrounding people, but packed rows and abrupt density boundaries persist at the head/hair and shoulders; dense peach-coloured facial figures remain repetitive. The requested organic perimeter transition is not consistently achieved. The user subsequently rejected the result and found the previous result more natural, particularly in crowd distribution and shoulder/lower dispersal. It is not approved for deployment. No further generation is authorized.

## Historical benchmark and reference strategy for the rejected trial

The user's two supplied male crowd images are the primary visual benchmarks: [frontal](assets/crowd-portrait/benchmark-frontal.png) and [profile](assets/crowd-portrait/benchmark-profile.png). Match their photographic depth, rich natural colour, organic human variation, gradual density transitions and irregular dispersing boundaries. Preserve recognizable human figures and a high, nearly perpendicular view. The customer's original determines identity, facial proportions, expression, head orientation, clothing and composition, including side profiles. Neither reference supplies those characteristics.

The earlier woman's generated result (`.tools/crowd-review/02-solo-2-3.jpg`) is only the before comparison showing what needs improvement. It is not a quality floor or target. Use its exact original, `frontend/e2e/fixtures/fictional-customer.jpg`, for the next proposed portrait-ratio experiment.

For this first experiment, retain the existing source-plus-one-style-reference job flow: Image 1 is the woman's original; Image 2 is the new frontal male benchmark. The profile benchmark also defines the visual acceptance standard, especially edge dispersal and head-orientation preservation. It is not an additional model input in this first test. Using the frontal reference for the woman's portrait limits competing pose cues while retaining the existing single-reference snapshot. Do not create a collage, geometric guide or preprocessing stage. A woman's result alone cannot validate side-profile handling; a profile-source trial would need separate approval later.

The provider adapter accepts multiple reference images, but the current queued-job snapshot stores one. This proposal keeps that working path rather than changing job/reference storage just to supply both benchmarks simultaneously. Both originals are preserved unmodified in review assets; they are not installed as live generation references yet. Their generation provenance is not independently established here.

## Historical prompt assessment before the rejected trial

The original scene already asks for organic scatter, but does not clearly describe the density falloff around the silhouette. The appended request to make people "somewhat more visible" is ambiguous about camera height and may encourage a lower view; that is a hypothesis, not an established cause of distortion. The earlier six prompt/layout trials did not demonstrate a reliable solution. The local renderer was rejected and remains frozen. Neither study establishes a need for more architecture.

## Historical complete experiment prompt — rejected result

Use [crowd-generative-candidate.prompt.txt](crowd-generative-candidate.prompt.txt) as the complete experimental prompt, replacing the old combined scene/reference wording rather than appending conflicting instructions. It is a review draft only; production identity/scene/reference constants and the database prompt are unchanged.

The draft explicitly separates source identity from style, uses the near-perpendicular view requested by the user with only slight obliquity for visible people, and gives clothing, spacing, density and shadows the job of describing facial tone. It asks for irregular dispersing boundaries without dissolving identity-defining facial features. All likeness remains formed by clothed people on flat ground.

## Historical experiment plan and acceptance

After approach approval and a separately authorized paid budget: one candidate, no automatic retries, same woman's source and 2:3 framing, existing configured model and 2K setting. Reuse the saved before result rather than paying to regenerate it. This tests the revised prompt and reference together; it does not isolate which change caused a difference or establish reliability.

Present the source, before result and candidate alongside both new benchmarks. Review the complete image at normal photo/print size, then native face, figure and edge crops without sharpening. Judge likeness, expression and head angle; tonal depth and natural colour; readable clothed people and shadows; and organic density falloff without a compressed cutout border. Reject washed-out stippling, repeated rows, flat painted facial surfaces, face-shaped terrain, inconsistent figure scale or camera-induced facial foreshortening.

The user must personally review and explicitly approve the actual result before any improvement goes live. A successful solo preview is not evidence of couple/group/profile reliability; any broader trial needs its own reviewed proposal and budget. If the preview fails, retain the restored baseline and review evidence before further work. No new engine, model, processing stage or architecture is proposed.
