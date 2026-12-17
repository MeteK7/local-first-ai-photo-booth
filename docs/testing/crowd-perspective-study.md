# Crowd Portrait perspective-compensation study

Current status, **2026-12-17 (Europe/Istanbul)**: the subsequent local renderer was rejected by the user for poor photographic quality and rolled back. It is [preserved and frozen](crowd-local-renderer.md). The original reference-assisted generative workflow is live again. The controlled-render recommendation below is historical and superseded by [the simpler generative proposal](crowd-generative-next-step.md). No further renderer work, architectural changes or paid generation is authorized by this document; future improvements require the user's approval of actual visuals before deployment.

Evaluated on 2026-12-16 using the booth's configured `gemini-nano-banana-2.1` provider. This is an experimental study, not a change to the released theme.

## Finding

The flat-ground geometry can be compensated while retaining an oblique view. The tested image-generation approaches do not reliably preserve that geometry **and** the construction from distinct, fully clothed people. Neither candidate should replace the current theme based on these results.

The three prompt-refinement results retain a readable resemblance and visible crowd texture, but facial proportions/head angle vary, facial regions merge into peach-coloured masses, and figure scale/density are uneven. Adding the subject-specific layout guide improves control of the overall silhouette, but all three guide-assisted results introduce a skin-like continuous surface or relief beneath small figures. Some facial figures become much smaller than those in the hair and clothing. Better likeness alone is not a pass.

This does not prove that every possible prompt or reference will fail. It establishes that this refined prompt and this coarse geometric guide are insufficient with the configured model. Three repeats per arm, on one solo portrait, are a feasibility screen rather than a statistical reliability claim. Couples, groups, landscape live generation and other source head angles were not covered by this paid comparison.

## Camera and formation

The prototype fixes an oblique camera at 55° **above the ground** (35° from vertical), with a distant long-lens view. It keeps every person's feet at `z = 0` and uses upright 1.7 m geometric human proxies. No part of the crowd lies on a face-shaped height field.

For each target image point, it solves for a ground position whose visible torso centre projects back to that point. Using only the feet's ground-plane homography would miss the upright body's vertical screen offset. The representative torso-centre height is 0.95 m; actual body shapes and clothing would need an image-space render/optimization loop for more exact colour placement. [OpenCV's homography explanation](https://docs.opencv.org/4.x/d9/dab/tutorial_homography.html) describes the planar mapping underlying this calculation.

The original face is treated as a 2D projected target. Its head pose, eye-line tilt, feature spacing and expression are not reinterpreted as the aerial camera's view of a giant 3D face. Ground positions are pre-compensated before rendering; the completed people and shadows are never perspective-warped afterward.

Irregular sampling uses additional density in detected facial regions and high-contrast edges, with a minimum projected separation box. Clothing colours sample the source. Bodies remain at a common physical scale; detail is not obtained by shrinking only the people in the eyes or mouth. The camera distance limits ordinary near/far scale variation instead of artificially resizing foreground bodies.

All six fictional subject/orientation guides were prepared offline:

| Source | Ratio | Geometric people | Uncompensated target-point RMS | Compensated target-point RMS | Near/far scale variation |
| --- | --- | ---: | ---: | ---: | ---: |
| Solo | 2:3 | 8,229 | 101.96 px | < 0.000001 px | 4.64% |
| Solo | 3:2 | 3,871 | 71.65 px | < 0.000001 px | 3.15% |
| Couple | 2:3 | 2,607 | 47.67 px | < 0.000001 px | 2.05% |
| Couple | 3:2 | 5,740 | 68.88 px | < 0.000001 px | 3.07% |
| Four people | 2:3 | 4,079 | 46.69 px | < 0.000001 px | 2.13% |
| Four people | 3:2 | 8,961 | 67.51 px | < 0.000001 px | 3.22% |

These errors measure the **analytic proxy-centre projection**, not facial landmarks or the live image outputs. They validate the camera/placement math only. The proxies are sparse, graphic and low contrast; the QA-only GrabCut foreground estimate is not suitable for arbitrary customer photographs. They are layout references, not production-quality crowd photographs or evidence of preserved human realism.

## Six-generation comparison

The user approved a new six-generation budget after the original seven-call review was exhausted. The new ledger is separate; failures or uncertain responses consume a slot, and no automatic retries are allowed.

The study interleaves A/B three times:

- **A — prompt refinement:** the fictional solo source, existing crowd style reference and the refined scene/camera/flat-ground prompt.
- **B — layout assisted:** identical inputs plus a third image containing the compensated, subject-specific camera-view layout. Explicit image roles assign identity to Image 1, photographic crowd material to Image 2 and projected layout to Image 3.

The provider supports image-conditioned composition; the references are still generative inputs rather than a geometric constraint enforced by this integration. [Gemini image-generation documentation](https://aistudio.google.com/docs/image-generation#4-advanced-composition-combining-multiple-images) describes multi-image composition. The actual input hashes and full prompts are retained with this experiment.

Every run requested 2K portrait output with the same source, model, style reference and camera instructions. All six completed at 1696 × 2528, with exactly one recorded live provider attempt per job.

| Attempt | Arm | Review at full composition and native detail |
| --- | --- | --- |
| 1 | A, repeat 1 | Readable but coarse face; patchy facial reconstruction, head-angle/proportion drift, dense peach masses. |
| 2 | B, repeat 1 | Stronger silhouette; pronounced skin-like facial surface/relief, much smaller figures in facial areas, enlarged near figures. |
| 3 | A, repeat 2 | Readable likeness; altered head/neck proportions, overly dense merged facial figures, simplified clothing. |
| 4 | B, repeat 2 | Guide influences framing and outline; facial colour reads as an underlay, small repetitive figures dominate the torso. |
| 5 | A, repeat 3 | Visible crowd texture and resemblance; face/viewing-angle drift and repeated peach figures remain. |
| 6 | B, repeat 3 | Readable likeness and clearer outline; face-like relief/underlay and inconsistent figure scale remain. |

No sample passed the combined requirements. The same frame-relative 320 × 320 native-pixel crops were reviewed for forehead/facial areas, central facial areas and torso, without sharpening. YuNet detects the source face but did not return collective-face landmarks on these six results at the existing 768 px analysis scale; it cannot supply a validated numerical face-geometry score here. Detector failure is not itself a recognizability verdict.

Local evidence under `.tools/crowd-perspective-study/`:

- `live-comparison.jpg`: original, offline guide and all six outputs, with three A results above three B results.
- `live-native-details.jpg` and `detail-crops.json`: exact native crop locations and contact sheet.
- `live-attempts.json`: six completed attempts, job IDs, model, prompt paths, input fingerprints, reference hashes and accounting counts.
- `live-01-prompt-r1.jpg` through `live-06-layout-r3.jpg`: native masters, with alternating arms.
- `solo-2-3/`: exact guide, separate ground-plan diagnostic, target, prompts, saved flat-ground positions and metrics. Other subject/ratio folders contain the five additional offline studies.

The guide and its ground plan are different images: only the **already projected camera-view guide** is supplied to the model. Sending the ground plan as though it were the final view would invite another perspective warp.

## Historical recommendation — superseded after visual rejection

Keep the moderately oblique camera. For dependable geometry, use explicit flat-ground placement and a render-based layout, rather than asking the generator to discover the inverse projection in prose.

1. Build a robust subject mask and source-space feature targets, preserving the original pose and composition without an anisotropic face warp.
2. Solve positions on the flat ground with a fixed camera and realistic upright human dimensions. Use projected body silhouettes/centres, actual occlusion and short ground shadows in the optimization.
3. Optimize clothing palettes and local density against the camera-view target. Increase sampling near identity-defining details while retaining distinguishable heads, shoulders and bodies at a similar scale. At finite output resolution, arbitrarily small facial details and fully separated large people cannot both be guaranteed; larger native output or more image area per face may be needed.
4. Render a sufficiently realistic crowd reference, including the human material in the facial regions. The current sparse graphic guide leaves too much appearance for the model to invent and should not be treated as a successful final reference.
5. If AI finishing is used, constrain it to individual people/material regions and verify that person/ground masks, feature geometry and scale survive. Reject painted/skin underlays, relief and deformation. An unconstrained full-image redraw can undo correct placement.

Subject-specific layout control is therefore the stronger direction, but this experiment does **not** show that merely attaching another reference solves the problem. If the generator continues to alter the layout, use the controlled render as the final geometry, with AI limited to appearance refinement. A genuinely realistic human-asset/render pass and broader repeated validation are still required before release.

## Reproduction and validation

### Historical controlled-render follow-up — frozen

After the user's instruction to proceed, `scripts/render_controlled_crowd.py` adds a local controlled renderer. It ray-traces volumetric clothed human proxies into a 16-direction material/shading atlas, then instances those views at the compensated positions with camera-dependent scale. This is a distant-camera impostor approximation, not a full scene path tracer. All feet stay coplanar. The output canvas starts with plain ground; source pixels determine clothing colours only and are never pasted beneath the people. The original sparse diagnostic guides and paid-review inputs are preserved.

The final-render sampling is denser than the diagnostic guide, at the same physical human size. This improves whole-portrait contrast without drawing a continuous face. Separate material masks retain skin, hair, shirt, trousers and shoes. It currently uses simplified ellipsoid anatomy, one standing pose with varied yaw, approximate short ground shadows and a heuristic clothing-colour compensation. These assets are visibly synthetic, and the likeness remains lower contrast than required. **This is a working geometry/render prototype, not a successful photographic replacement or a deployed live-app change.** Production integration remains gated on visual quality; the next required work is realistic clothed human assets, natural pose/material variation and fitting the rendered colour field to the source while controlling overlap.

Verified renders are under `.tools/controlled-crowd/`: solo portrait (20,121 figures, 3392 × 5056) and four-person landscape (22,510 figures, 5056 × 3392). Both retain a 55° camera, zero-height feet and less than 0.000001 px analytic torso-centre projection error. That numerical error measures placement only, not the final face's perceptual accuracy. Each folder includes `controlled.jpg`, `preview.jpg`, `human-atlas.png` and `render.json`. No further paid calls were made.

Passed: 24 projection, budget and renderer checks, including material separation, transparent asset boundaries, shaded 3D geometry and rotations without physical-scale changes. These do not establish photographic quality. Run the renderer with:

```powershell
.\.venv\Scripts\python.exe scripts/render_controlled_crowd.py solo-2-3
.\.venv\Scripts\python.exe scripts/render_controlled_crowd.py group-3-2
.\.venv\Scripts\python.exe -m pytest scripts/tests/test_controlled_crowd.py scripts/tests/test_crowd_perspective_study.py -q
```

Offline preparation and numerical checks, from the repository root:

```powershell
.\.venv\Scripts\python.exe scripts/crowd_perspective_study.py solo 2:3
.\.venv\Scripts\python.exe -m pytest scripts/tests/test_crowd_perspective_study.py -q
.\.venv\Scripts\python.exe scripts/review_crowd_perspective.py
```

Change the offline case to `couple` or `group` and the ratio to `3:2` as needed. This preparation makes no network requests and does not change the booth database or production theme. Do not overwrite the live study's saved guide/prompts if preserving exact reproduction of its recorded inputs.

Passed: 15 offline projection/budget checks, 11 existing Crowd Portrait provider/reference/native-delivery tests, Python syntax checks and six real one-attempt accounting/input/output checks. The actual live harness was verified to reject a seventh slot **before settings, database or network access**. All six new paid attempts have been used; no additional calls are authorized. The old seven-call ledger is intact. Only loopback `photobooth_test` and isolated storage were used. The released prompt, bundled style reference, production database and Lookbook example were not changed.
