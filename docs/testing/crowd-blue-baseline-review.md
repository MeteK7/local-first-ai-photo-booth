# Blue-reference experimental baseline: comparative visual review

Latest user decision: Blue remains the best experimental baseline, not production approved. The second-subject result is partial improvement below the target. Garment fidelity alone cannot resolve the full quality gap. See [the proposed model-evaluation direction](crowd-model-evaluation-direction.md); no new paid generation, provider implementation or production change is authorized. Earlier garment-first recommendations are historical and superseded as the next paid step.

The user retained the latest result as a substantial improvement and the new experimental baseline. It is not final visual acceptance or permission to deploy. Keep the exact current revised prompt and Blue reference unchanged. The original live result remains a historical production comparison; rejected experiments remain rejected. This review supersedes the assistant's initial emphasis on defects, which understated the comparative gains. Initial observations are preserved in the attempt ledger.

The locked baseline is recorded in `.tools/crowd-blue-reference-preview-20261217/experimental-baseline.json`: exact prompt hash `149eed957344da1d1d7402d60bb8495243d103ddf584db90a1b99a799c568dd9`, Blue original hash `5e19b2215b4584f5ea37effbe71345246e97d798d981fab1f7fa6a0519d0c0bb`, and exact transmitted JPEG hash `4cf3b297fb353baf954ee88ad2cb0f7bdca404d655f314cc02a8e76ee902aed1`. Retain the existing model, 2K, 2:3 and architecture. The temporary woman is not a fixed production source or a set of hardcoded characteristics.

## Comparison

| Aspect | Latest result compared with original live result | Remaining gap to Blue / requested treatment |
|---|---|---|
| Face and likeness | Finer reconstruction and more nuanced eye/lip shading; the woman's expression and identity remain recognizable. | Blue has a finer, less repetitive facial figure texture; some figures in the latest face still read as similar round heads. Blue depicts a different source, so this comparison does not measure identity accuracy directly. |
| Richness and population | Greater clothing-colour variation and photographic depth, retaining a prominent portrait and substantial shoulder/chest gathering. | Fine anatomy and natural variation can still improve. Do not reduce crowd size, prominence or richness to solve residual defects. |
| Density progression | Better intermediate-density people connect the shoulder/chest formation with the surrounding plaza; less of an isolated solid bust surrounded by isolated pedestrians. | Some exterior pedestrians are regularly spaced, with repeated orientations. Blue's fringe is more irregular and locally varied. |
| Hair boundary | More surrounding people soften portions of the transition, especially near the top. | Top/side hair still contains tightly packed contour-following rows and narrow chains representing strands; the density drop can remain abrupt. Blue more often distributes moderately spaced people outside the hair edge. Preserve source hair identity and wave direction while loosening only the exterior distribution. |
| Ground | Open plaza remains readable; scene brightness is retained. | The new ground is warm off-white, closer to Blue's warm plaza than the original live result's relatively neutral tiled ground. Neither Blue warmth nor original tiling is the target; requested ground is neutral white. Existing prompt already specifies this twice and gives white precedence over the reference. |
| Clothing fidelity | Dark crew-neck silhouette broadly follows the source; no obvious borrowed denim collar, backpack straps or glasses. | The crowd forming the sweater shifts toward navy/blue, and two pale button-like clusters appear where the source has a plain dark knit. This is a real source discrepancy and possible reference influence, not proven causal transfer: individual clothing variation or a stochastic artifact could also explain it. |

The user considers the gains substantial relative to prior experiments. This single trial changes both prompt and reference, so it cannot isolate their effects or establish reliability across customers.

## Only targeted refinements worth considering

These are review proposals only. They have NOT been inserted into the baseline prompt, combined into another full rewrite, or tested.

1. Clothing fidelity is the clearest specific correction. Replace the existing source/style exclusion sentence with:

   "Reconstruct garment type, colour, neckline, pattern and fastenings only from Image 1. Do not introduce garment details from Image 2, or transfer its subject's identity, facial features, hairstyle, glasses, pose or composition."

   This is generic across customers: it does not demand the woman's sweater, a particular colour, gender or lack of glasses/buttons for other sources. It would replace existing wording, not be stacked as a second instruction.

2. Hair distribution is a narrower optional correction. Replace the final generic row-variation sentence with:

   "Vary individual orientations and spacing throughout; at the outer hair boundary, interrupt contour-following rows with irregular gaps and loosely spaced pedestrians while retaining the source hairstyle."

   The goal is local irregular spacing at the exterior, not making the crowd smaller, thinning the entire hair/face or changing the hairstyle. Since existing density instructions already request much of this, further wording alone may have limited effect. Preserve the improved shoulder/chest progression and avoid rewriting the general density paragraph.

3. Keep the existing neutral-white wording. Another stronger or longer whiteness instruction is not yet justified: the prompt already explicitly overrides Blue's ground colour. Record the warm cast as an acceptance issue; do not edit Blue, add colour preprocessing, change models or introduce another system on this evidence.

Keep the exact current baseline until the user approves a precise refinement and a separate experiment budget. No new generation or production change is authorized. Do not infer deployment approval from selection as an experimental baseline.

## Review artifacts

`.tools/crowd-blue-reference-preview-20261217/baseline-comparison.png` shows the complete original live result, Blue and the new result, proportionally resized without retouching. `review-garment-detail.png` is a native unretouched crop exposing the button-like clusters. Original images and exact transmitted inputs remain alongside them. Production files, live reference and Lookbook are unchanged.

## Latest follow-up direction

The user agrees with the assessment and refinement ideas but wants an unchanged-prompt/Blue second-subject comparison first. See [the proposed comparison](crowd-blue-second-source-test-proposal.md). A suitable different hairstyle/non-blue-clothing source is pending user selection and exact-source/test approval. Garment fidelity is the first prospective correction if contamination recurs; hair and ground-colour instructions remain deferred. No prompt changes, new paid request or production changes are authorized.
