# Continuous gathering: approved burgundy-subject comparison

Status: one controlled generation completed; user personal visual review pending. Exactly one request, zero retries, no production change or deployment. Authorization consumed. Do not classify the user's final acceptance before review or automatically replace the retained Blue baseline.

## Approved scope and actual request

The complete accepted draft received exactly the two requested refinements, no other wording changes:

1. Replace its first density sentence with: "Keep spacing variations subtle within identity-defining facial regions so that facial proportions and fine feature reconstruction remain accurate; make gaps and looser passages more pronounced toward the outer boundaries."
2. After the opening scene sentence add: "Keep the plaza neutral white regardless of the warmer ground colour in Image 2."

The exact [submitted complete prompt](crowd-continuous-gathering-approved.prompt.txt) and [two-edit diff](crowd-continuous-gathering-approved.diff.txt) are preserved. The runner reverses those two edits and asserts exact equality with the previously accepted draft before any request. UTF-8 prompt hash: `5119f493913e261a7ffc992da9ed50da87e8fb9e101518583bce34d35f612e71`.

The model, source and transmitted Blue reference match the previous same-subject run. Actual requested and reported response model: `gemini-nano-banana-2.1`. The original source hash is `9c5d1a384b1407e6170c818d0f6457bfc322225106b8af64008ccded376b5e4e`; transmitted source JPEG hash `6d9d6e203e96596bc25dae5bdc2d9fe67b1e12d11d4ab59d7fd9a41b595c62c5`; transmitted Blue JPEG hash `4cf3b297fb353baf954ee88ad2cb0f7bdca404d655f314cc02a8e76ee902aed1`. Existing source upload bytes were reused, without new preprocessing.

The comparison changes the complete approved prompt versus the older same-subject output, not just the two refinements in isolation: the intermediate review draft was not separately generated. Do not attribute results specifically to one refinement. Neither control nor ideal references were regenerated. Teal and Density-only remain review benchmarks, not additional model inputs.

## Initial visual comparison for user review

| Area | Observation |
|---|---|
| Source fidelity and composition | Broad identity, short swept hair and burgundy crew-neck shape remain. A substantial shoulder/chest population and prominent portrait are retained. Fine facial reconstruction does not clearly improve over the prior output. |
| Human construction and photographic richness | Visible crowd structure persists, but the latest facial figures are coarser and more repetitive than the previous result; they lack Blue/Teal's finer detail and natural photographic variation. This does not demonstrate a consistent improvement throughout the formation. |
| Internal density | The source face stays densely populated without gross holes. Subtle variations are present, but a convincing emergent portrait rather than a tightly filled portrait shape is not established. |
| Head/hair/shoulders/chest transition | Intermediate-density pedestrians are present near the outline and the lower gathering disperses. A strong face/hair contour remains; nearby pedestrians do not clearly form the intended continuous irregular transition across the entire boundary. |
| Clothing/accessories | No conspicuous invented glasses or blue jacket, but dark/pale diagonal bands still cross the plain shirt and resemble invented straps. The new wording has not demonstrated elimination of this discrepancy. Individual pedestrians wearing blue/white is not by itself contamination; aggregate strap-like structures absent from the source are the concern. |
| White ground | The plaza remains warm/pink off-white. It does not clearly meet the explicit neutral-white requirement. No retouching or white-balance adjustment was applied. |
| Three ideal references | Blue/Teal still show a more refined, rich crowd treatment. Density-only still demonstrates a more naturally connected fringe and cleaner white ground. Its smaller portrait framing is not the desired composition. Clothing fidelity alone would not establish acceptance even if it were fixed. |

Initial recommendation: this single result does not demonstrate a clear overall quality gain. Preserve it for user judgment and keep the exact prior Blue working baseline. No further prompt edit, paid request or deployment follows automatically.

## Timing and delivery

Request to complete response: 21.016 seconds. Including existing native JPEG handling: 21.414 seconds. Native output: 1696 x 2528. Reported usage: 2,848 input tokens; 2,180 candidate output tokens; 929 thinking tokens. Token usage is recorded, not a billing receipt.

All evidence is under `.tools/crowd-continuous-gathering-preview-20261217/burgundy/`:

- `new.jpg`: full-resolution native review image; `provider-image.bin`: exact returned image; `provider-response.json`: complete response including model and usage.
- `comparison.png`: full unchanged source, previous same-subject output, latest result.
- `references-comparison.png`: all three ideal references, complete and proportionally resized.
- `review.html`: native-linked image gallery, all comparisons and references.
- `face-hair-detail.png`, `garment-detail.png`: unretouched native crops.
- `prompt.txt`, `accepted-before-refinements.prompt.txt`, `two-approved-refinements.diff.txt`: exact approved text and refinement record.
- `attempt.json`: immutable input identities, single-request accounting, timing and initial observations. User review is pending.

Display boards use proportional resizing without sharpening, enhancement or retouching. Native image and references remain unchanged.

## Preservation

All ten protected runtime/configuration/reference/Lookbook/baseline files match pre-request hashes. No global model, other-theme code, database jobs, production usage rows, restart or deployment changed. Retained experimental baseline prompt/reference/output remain intact. The single generation allocation is consumed; no further paid request authorized.
