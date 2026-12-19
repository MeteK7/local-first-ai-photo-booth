# Crowd Portrait: Nano Banana 2.1 prompt and reference strategy

Latest follow-up: the user prioritizes the complete crowd treatment over garment fidelity and requested a complete candidate before any paid request. See [the continuous-gathering prompt review](crowd-continuous-gathering-review.md). The earlier roles-only suggestion below is historical and must not be appended to the new draft. Baseline, model, reference and production remain unchanged.

Status: investigation and wording proposal only; no paid generation, production change or active experiment authorized. The user has chosen `gemini-nano-banana-2.1` for all AI themes. Current resolved Settings already selects it, so no model change or restart is needed. All generative AI themes use the shared setting at job creation; no per-theme model upgrade is proposed. No other model, OpenAI image provider, custom renderer, preprocessing or new generation stage is in scope.

## Cancellation and preserved baseline

Further Nano Banana Pro work is cancelled. Its one earlier paid request had already completed under the user's explicit approval before this cancellation. Preserve its output, usage and findings accurately; do not relabel a completed request as never made, erase its ledger or repeat it. Nano Banana 3 remains rejected, its second-subject gate closed. No unused authorization is active for new work.

Keep `.tools/crowd-blue-reference-preview-20261217/new.jpg` as the working experimental baseline, not final accepted. Preserve its exact complete prompt and Blue image unchanged. Prompt UTF-8 SHA-256: `149eed957344da1d1d7402d60bb8495243d103ddf584db90a1b99a799c568dd9`; transmitted Blue JPEG: `4cf3b297fb353baf954ee88ad2cb0f7bdca404d655f314cc02a8e76ee902aed1`. The live implementation remains its prior configuration; selecting this experimental baseline does not authorize installing its prompt/reference in production.

## Findings and their limits

The ideal references combine several properties: fine individually readable clothed people, rich natural colour and coherent shadows, accurate collective facial features, a substantial population, and irregular density progression from a prominent portrait into open plaza. These properties need to hold across face, eyes, lips, hair and garment; surface stippling on an otherwise conventional photograph fails. Improving only the copied garment detail also fails.

The retained 2.1 Blue result improved treatment, but invented button-like clusters on the woman's plain sweater and strap-like bands on the burgundy subject indicate imperfect source/style separation. They are consistent with reference influence; a controlled test has not established their exact causal mechanism. Pro was coarser with a hard boundary; Nano Banana 3 improved conventional likeness at the expense of all-people construction. The camera-angle variant did not provide a usable fix. Do not carry their prompt changes forward automatically.

Our actual adapter submits a text instruction and two inline JPEGs. It supplies no separate enforced style/content channel or region-specific reference weight. A full Blue portrait therefore presents the model with both desired visual treatment and unwanted identity/wardrobe cues. The words "style reference" are guidance rather than a technical guarantee of isolation. Naming more prohibitions is not demonstrated to cure this.

The current prompt already contains detailed fine-scale, all-people and density-falloff requirements. Rewriting or repeatedly appending those instructions would revisit rejected directions without evidence. It would also make it difficult to tell which change helped.

## Recommended reference strategy

Retain the full unmodified Blue as the one actual style input. It remains the strongest demonstrated input for this workflow. It preserves the very global portrait prominence, crowd scale, richness and dispersal that a tiny texture patch or crop might lose. Do not crop, mask, recolour, blur, retouch, synthesize a new reference or create a montage/preprocessing pipeline.

Retain Teal and Density-only as complementary acceptance benchmarks. Teal informs richness and organic human variation; Density-only informs continuous spacing and white ground, not small portrait framing. Adding all three full portraits to the request is not a demonstrated fix for leakage: it adds more source-independent garments, hairstyles and poses, and would change the current one-reference job snapshot. It is not recommended as the first change. A text-only test would remove the strongest demonstrated visual guide. Swapping Blue for Teal could merely substitute another unwanted outfit. Neither is the preferred next action.

## One targeted proposed wording replacement

Replace only the complete final Image 1 / Image 2 role block, beginning "Image 1 is the source photograph and the sole source..." through the final row-variation sentence. Exact replacement is in [the review-only role text](crowd-source-style-roles-review-only.txt). It has not been installed in the baseline or runtime.

The replacement binds garment type, colour, neckline, pattern, seams, fastenings and accessories to Image 1; describes the allowed photographic and crowd attributes of Image 2; and applies the human-figure construction throughout the likeness. It distinguishes the clothing worn by tiny pedestrians from the aggregate garment the portrait depicts. Varied tiny blue/white shirts can be natural crowd variety; a new overall blue jacket, opening, button row or shoulder straps absent from the customer's photo is a source-fidelity error.

The wording remains generic: it does not hardcode the test woman's sweater, burgundy colour, gender, absence of glasses or absence of buttons. Genuine customer accessories and fastenings must survive. Image 1 always means the actual customer's capture in production. Exact test portraits remain temporary inputs only.

All identity/scene text, thousands-of-people requirement, figure scale, original slightly oblique camera wording, crowd prominence, substantial shoulder/chest gathering, existing continuous density paragraph and neutral-white ground requirement remain unchanged. This is a replacement of the role block, not a complete simplification or growing list of appended corrections. It may reduce ambiguity; it has not been tested and cannot be promised to solve the remaining distribution or realism problems.

Google's [image-generation guidance](https://aistudio.google.com/docs/image-generation#best-practices) supports describing intended properties concretely and positively. That general guidance is not evidence that this draft will meet the benchmark, nor does it guarantee reference independence.

## Resource discipline and next decision

No new request, budget or runner is created by this investigation. Present this role replacement for the user's review first. If the user later authorizes a test, the burgundy subject is a useful source because it already exposed strap-like contamination and has a saved 2.1 comparison. A corresponding test would compare that same source against its existing output with only the role block changed; do not change the model, source, Blue, 2K, 2:3, camera or density paragraph at the same time, and do not regenerate the control. The exact complete candidate and budget would need approval before execution.

Judge full photographic richness, fine coherent human construction, likeness, accurate garment/accessories and natural head/hair/shoulder/chest dispersal against all three ideals. Correct clothing without overall quality is not acceptance. If a bounded future test fails to improve the complete result, stop and preserve the baseline; do not automatically queue another prompt, model or reference test. No multi-stage repair process follows from this proposal.

## Preservation checks

Current resolved model: `gemini-nano-banana-2.1`. Exact baseline prompt/reference and all ten protected runtime/configuration/Lookbook/baseline files match their pre-Pro hashes. No external generation request, database mutation, model update, reference installation or deployment occurred in this investigation. Completed Pro evidence is retained with the later cancellation recorded separately.
