# Crowd Portrait: prompt refinement versus alternative-model evaluation

Latest user decision: retain Nano Banana 2.1 for all AI themes and the best Blue result as working experimental baseline. Further Pro/model-switch work is cancelled; the earlier one Pro request had already completed and remains preserved. No paid requests, prompt/reference installation, production changes or deployment authorized. See [the current prompt/reference strategy](crowd-2-1-prompt-reference-strategy.md). Earlier model-switch recommendations below are historical.

Latest user decision: Nano Banana 3 is rejected as a significant regression. Preserve the 2.1 Blue baseline, not production accepted. See [the proposed Nano Banana Pro model-only test](crowd-pro-model-only-proposal.md), pending approval. No new paid request, OpenAI model, provider implementation or production change is authorized. Earlier independent-provider options are superseded by the user restriction.

Evaluation update: user approved the conditional model-only test. One woman request completed; overall visual-improvement gate failed, so burgundy was not generated. See [the actual comparison and report](crowd-nb3-comparison-review.md). No retries, prompt/provider/production changes or deployment. Earlier proposal-only budget statements below are historical.

Status: direction proposal only. No new image generation, provider implementation, prompt edit, production change or deployment authorized. The current exact Blue configuration remains the best experimental baseline, not production approved. The user reviewed the second subject as partial improvement below the required quality.

## Assessment

Pause further paid prompt-only tuning as the next investment. The Blue reference and revised prompt produced material improvement, so the current model is not demonstrated incapable. However, multiple prompt/reference experiments have not established reliable progress to the target. Existing instructions already ask for source-only identity and accessories, fine human scale, natural varied orientations, continuous irregular crowd dispersal, no compressed contour rows and white ground. Similar failures persist across two different subjects. Another wording correction may help a specific failure, but there is no evidence it will fix the larger photographic and crowd-organization gap. The invented button-like details and strap-like bands are source-fidelity discrepancies consistent with contamination; their exact causal mechanism remains unproven.

A generic garment-source correction remains reasonable later. It must not be sold as a solution to the boundary, repetitive distribution, density progression or overall realism deficiencies. No further garment-only paid attempt is recommended before the model decision.

## Proposed first candidate: Nano Banana 3

The running model is `gemini-nano-banana-2.1`. Google's current documentation lists `gemini-nano-banana-3` with text/image inputs, native 2K output and generateContent support. Google reports improved visual quality, finer textures, instruction following and subject/style consistency. These support evaluating it; they do not demonstrate that it meets Crowd Portrait benchmarks or avoids clothing transfer.

Sources checked on 2026-12-17:
- [Official model documentation](https://aistudio.google.com/docs/models/gemini-nano-banana-3)
- [Google announcement and claimed improvements](https://blog.google/innovation-and-ai/models-and-research/gemini-models/nano-banana-3/)
- [Image generation settings and resolution table](https://aistudio.google.com/docs/image-generation)

This is the least disruptive next comparison because it stays within the existing Gemini provider and documented API pattern. It does not call for layers, segmentation, geometry, preprocessing, tools, a multi-stage workflow or any new provider. Documentation compatibility is not runtime compatibility: access and response handling still require verification when an experiment is approved. Do not change the production model setting. No runner or provider code has been added for this proposal.

Keep 2K and 2:3, rather than upscale to hide the quality gap. Google's current table lists 1664 x 2496 for Nano Banana 3 at 2K/2:3 versus the saved 1696 x 2528 baseline. Keep native dimensions and show a consistent display size, without stretching or enhancing results. A different model can change default internal reasoning; this is a model-replacement comparison, not isolation of its internal mechanisms.

## Independent-model option, not a second automatic round

OpenAI `gpt-image-2.6-sunburst` is an alternative if the user prefers an independent model family. Its official guidance recommends it for demanding detail, layout and edit accuracy and supports image generation/editing inputs. It would require separate access and a request-format path, so it is not the minimum-work first choice. No integration is authorized or proposed for implementation now. Public documentation does not establish superiority for fine crowd portraits. It is not an automatic follow-up if Nano Banana 3 fails.

Sources:
- [OpenAI model](https://developers.openai.com/api/docs/models/gpt-image-2.6-sunburst)
- [OpenAI image prompting and model choice](https://developers.openai.com/api/docs/guides/image-prompting)

## Bounded comparison to approve or decline

Proposed budget: at most two new images from one candidate model, one for each of the two already reviewed sources; no retries. Reuse saved current-model results rather than regenerate the control. Keep exact current complete prompt, source JPEG preparation, actual transmitted Blue JPEG, 2K and 2:3. Change only the selected model. No simultaneous garment wording edit, new reference, new renderer or production work. This budget is NOT approved yet.

The temporary sources are the original woman and latest attached short-haired person in a burgundy shirt. They are test inputs only. Production Image 1 must always be the actual customer capture; no source-specific traits may be hardcoded into the prompt or production.

Compare against the ideal Blue, Teal and Density-only benchmarks as well as the saved experimental outputs. Judge the entire image and unretouched native details. Required dimensions are recognizable source identity/expression/hair; accurate garment/accessories; rich photographic tone and fine individually readable humans; irregular non-repetitive spacing; continuous dense-to-moderate-to-sparse transition especially at head/hair; and requested neutral white ground. Preserve the substantial crowd and portrait prominence. Fixing only invented buttons/straps does not pass.

Record time, usage/cost and any delivery failure during those same calls; do not add extra measurements or paid calls. Treat quality consistently across both subjects as the first gate. A two-image comparison can eliminate a poor candidate or justify further product validation; it cannot establish production reliability. User personal review and separate deployment approval still govern release.

Stop rule: if the candidate does not materially close the photographic/spacing/boundary gap while preserving source fidelity on both subjects, stop this evaluation. Do not automatically request more prompts, retries, higher resolution, new providers or another model. Report no qualifying improvement and keep the current live implementation unchanged. Defer the improvement from the release rather than let this become indefinite research. Any independent-model test or subsequent production validation requires a new explicit decision and budget.

## Preserved baseline

Prompt SHA-256: `149eed957344da1d1d7402d60bb8495243d103ddf584db90a1b99a799c568dd9`.
Blue original SHA-256: `5e19b2215b4584f5ea37effbe71345246e97d798d981fab1f7fa6a0519d0c0bb`.
Transmitted Blue JPEG SHA-256: `4cf3b297fb353baf954ee88ad2cb0f7bdca404d655f314cc02a8e76ee902aed1`.
Both existing experiments and all prior rejected artifacts remain preserved. No new image or integration has been created for this assessment.
