# Nano Banana Pro: one approved model-only result

Latest user decision: retain Nano Banana 2.1 for all AI themes and the best Blue result as working experimental baseline. Further Pro/model-switch work is cancelled; the earlier one Pro request had already completed and remains preserved. No paid requests, prompt/reference installation, production changes or deployment authorized. See [the current prompt/reference strategy](crowd-2-1-prompt-reference-strategy.md). Earlier model-switch recommendations below are historical.

Status: completed, personal user visual review pending. Exactly one generation, zero retries, no deployment. The single-call authorization is consumed. The best experimental baseline remains Nano Banana 2.1 Blue; neither Pro nor the baseline is production approved.

## Actual request and invariants

Request: `https://generativelanguage.googleapis.com/v1/models/gemini-3-pro-image:generateContent`. HTTP 200; response modelVersion `gemini-3-pro-image`. The exact prompt, original/uploaded woman source, transmitted Blue JPEG and generationConfig were checked before the request. Only model changed. No camera-angle prompt, garment correction, new provider, processing stage or additional reference input was introduced. Request remains 2K, 2:3; native output is 1696 x 2528.

Prompt UTF-8 hash: `149eed957344da1d1d7402d60bb8495243d103ddf584db90a1b99a799c568dd9`. Uploaded source hash: `e5068017317dbba59ce514fbfa2275d930770995751cf6d6fe49ef0850c4e7c1`. Uploaded Blue hash: `4cf3b297fb353baf954ee88ad2cb0f7bdca404d655f314cc02a8e76ee902aed1`.

## Visual findings for user review

| Dimension | Pro observation and comparison |
|---|---|
| Consistent construction from people | Face and hair resolve more clearly into a gathering than the rejected Nano Banana 3. This corrects that model's photographic-surface tendency locally. Facial figures nevertheless look uniform, beige and simplified. |
| Photographic richness and fine detail | Visible bodies, varied hair-region clothing and coherent shadows give physical depth. Compared with Blue and Teal, larger figure scale and repeated arrangements produce coarser facial tones and less refined photographic reconstruction. It is not enough to make people visible if likeness and richness deteriorate. |
| Source facial fidelity | Broad identity is readable, but eyes/mouth/proportions and oblique viewing treatment are less faithful than the retained 2.1 Blue result. No quantitative identity score or acceptance is claimed. |
| Clothing/accessories | Predominantly dark garment with crew-neck suggestion; no obvious large blue buttoned outer layer or transferred glasses as in Nano Banana 3. This gain alone does not establish complete source fidelity or visual acceptance. |
| Head/hair transition | Top and side hair remain tightly outlined. The gap between silhouette and sparse background pedestrians is too abrupt in places. Blue/Teal provide a more irregular fringe rather than the Pro cutout contour. |
| Shoulder/chest and lower dispersal | Standing figures and shadows are prominent; the lower gathering loosens into pedestrians, but repeated orientations/rows persist and some dense shoulder crowd reaches the frame edge. The substantial gathering is not replaced by a tiny bust, but it lacks the ideal fine-grained crowd organization. |
| Density-only benchmark | The benchmark's continuous dense-to-moderate-to-sparse progression remains unmet around the whole head/hair; a large dense portrait with scattered exterior pedestrians is not sufficient. Its smaller portrait framing is not the target. |
| Background | Relatively neutral pale grey/white plaza. This is a local observation, not compensation for deficiencies in the crowd portrait itself. |

Compared with the original live result, Pro retains a similarly coarse, clearly human construction but does not establish the finer richness and boundary improvements sought. The later failed camera-angle validation is included for context only; its altered prompt was not used. The actual images, including native crops, are provided so the user can make the final visual judgment. No automatic baseline replacement, acceptance or deployment follows.

## Timing, usage and estimated cost

- Complete HTTP request/response: **20.454 seconds**.
- Provider and existing native JPEG handling: **20.904 seconds**.
- Reported input: 1,214 tokens; reported candidate output: 1,281 tokens; thinking: 256 tokens.
- Candidate modality details identify 1,120 image tokens; 161 remaining candidate tokens have no reported modality and are estimated at the text rate.
- Estimate: $0.002428 input + $0.134400 image + $0.005004 non-image/thinking = **$0.141832 USD**, approximately 14.2 cents.

Estimate uses standard rates of $2 / million input tokens, $120 / million image tokens, and $12 / million text/thinking tokens. It is not a billing receipt and excludes tax/account adjustments. No search/tools requested. [Official pricing](https://aistudio.google.com/docs/models/gemini-3-pro-image#pricing).

## Personal review materials

Full-resolution files and native-linked gallery: `.tools/crowd-pro-comparison-20261217/woman/review.html`. Select any image for its full native file.

- `new.jpg`: Pro native review master; `provider-image.bin`: exact returned image; `provider-response.json`: full response envelope including reported model and usage.
- `models-comparison.png`: retained 2.1 Blue, rejected Nano Banana 3, new Pro.
- `ideal-references.png`: all three ideals, Teal / Blue / Density-only.
- `history-comparison.png`: unchanged source / original live result / separate camera-angle validation.
- `face-hair-detail.png`, `garment-density-detail.png`: unretouched native crops.
- `attempt.json`: accounting, request/model, hashes, timing, cost estimate and pending user review.

Boards resize complete images proportionally for display without sharpening, colour correction or retouching. Native masters and references remain intact.

## Production preservation

All ten protected files match pre-request hashes, including configuration/global model, shared AI-theme execution paths, live reference/Lookbook, exact experimental prompt and Blue asset. No production jobs, usage rows, global-model update, other-theme changes, restart or deployment occurred. The woman's photograph remains a temporary test input only. No second generation is authorized.
