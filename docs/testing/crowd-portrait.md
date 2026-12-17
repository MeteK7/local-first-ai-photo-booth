# Crowd Portrait verification

Current implementation (2026-12-18): user-approved complete prompt and new blue reference are installed via `20261218_30`, using the existing Gemini workflow and shared Nano Banana 2.1. See [implementation/validation](crowd-new-blue-implementation.md). Older release and rollback notes below are historical and preserved.

On **2026-12-17 (Europe/Istanbul)** the operating booth was restored to the original reference-assisted generative implementation and its previous Lookbook image. The local renderer was rejected by the user for washed-out portraits, weak facial definition and speckled figures; it is disabled and preserved as a [frozen experiment](crowd-local-renderer.md). Live readiness, external Gemini processing and the exact restored sample were verified without a generation request. The production catalog prompt matches the original migration, and the bundled style reference is unchanged. See [the proposed next step](crowd-generative-next-step.md); no further improvement may be deployed without the user's personal review and explicit approval of actual visual results.

## Release status

Implemented independently as `crowd-portrait` / **Crowd Portrait** / **Kalabalıktan Portre**. Following visual review, migration `20261212_21` seeds it enabled; `20261212_22` adds nullable reference-input snapshots without changing existing jobs.

Released to the local booth on 2026-12-12 after confirming there were no active sessions, pending AI jobs or pending print jobs. The operating `photobooth_dev` database is now at `20261212_22`, Crowd Portrait is enabled beside the existing six themes, and the booth was restarted through `scripts/start.ps1`. Database/storage readiness and HTTP delivery of the local preview and configured thumbnail were verified successfully.

All six subject/orientation cases have now been reviewed under the final reference-assisted settings. The initial six-call budget covered the prompt-only baseline and five reference-assisted cases. The user then explicitly authorized one additional solo-landscape attempt, which completed successfully at 2528 × 1696. Seven paid attempts were used in total, without automatic retries. No attempts remain under that original budget.

On 2026-12-16, the user separately approved six new calls to compare perspective-compensating prompt refinement with a subject-specific layout guide. All six completed with no retries; neither candidate met both the facial-geometry and individual-human requirements. See [the perspective-compensation study](crowd-perspective-study.md) for the experiment and evidence. Its subsequent controlled-render recommendation is superseded by the user's rejection of the local renderer. These six experimental candidates were not deployed, and the separate six-call budget is exhausted.

## Generation and delivery

The initial scene prompt is frozen in the catalog migration and remains editable through the existing `set-ai-template` command. `app/ai_theme_prompts.py` supplies the isolated identity prefix and explicit image roles. No skin-preservation instructions from other themes are added to Crowd Portrait. Existing theme identity instructions remain unchanged.

Prompt-only review showed a recognizable portrait but overly regular rows and coarse facial reconstruction. The next attempts used the supplied reference as a second, style-only image. The customer original is always Image 1. The style reference is Image 2 and must not contribute its subject's identity, pose or clothing. The exact reference hash is saved with each new job, checked before use and included in replay identity. Existing reference-free replay keys are unchanged. Missing or altered reference files fail before a provider attempt.

The bundled reference is a metadata-free JPEG copy of the user-supplied `codex-clipboard-c293403e-aba6-4e7b-aba9-f9caeb4d8e38.png`, stored under `backend/app/assets/ai-references/` by SHA-256. No live customer pictures were used for QA. Fictional couple/group source photos and their exact built-in generation prompts are in [assets/crowd-portrait](assets/crowd-portrait/README.md).

The configured provider still receives a 2K request with the selected aspect ratio. Native output dimensions are preserved in `ai-generated/<job-id>.jpg` after EXIF orientation and metadata removal, using JPEG quality 95 without chroma subsampling. Preview, direct download, LAN QR and Drive upload resolve this master. There is no digital-delivery resize or ratio crop. A separate `ai-print/<job-id>.jpg` uses the existing 1800 × 1200 or 1200 × 1800, 300 dpi normalization for physical and developer-file printing. The master dimensions are recorded on the completed job.

## Live review on 2026-12-12

| Attempt | Source | Output | Input method | Native pixels | Observation |
| --- | --- | --- | --- | --- | --- |
| 1 | Solo | Portrait | Prompt only | 1696 × 2528 | Readable likeness; overly regular rows and coarse facial regions. |
| 2 | Solo | Portrait | Source + style reference | 1696 × 2528 | Cleaner ground and framing; candidate Lookbook sample. Some aligned figures remain. |
| 3 | Couple | Portrait | Source + style reference | 1696 × 2528 | Both subjects, glasses, hair and rust/navy clothing retained. |
| 4 | Couple | Landscape | Source + style reference | 2528 × 1696 | Both subjects retained with surrounding scattered people. |
| 5 | Four-person group | Portrait | Source + style reference | 1696 × 2528 | All four faces, relative arrangement and contrasting clothing retained. |
| 6 | Four-person group | Landscape | Source + style reference | 2528 × 1696 | All four subjects retained; figures and shadows remain visible. |
| 7 | Solo | Landscape | Source + style reference | 2528 × 1696 | Recognizable face, hair, expression and dark clothing; individual people and surrounding shadows remain visible. |

The ignored workspace folder `.tools/crowd-review/` retains the attempt ledger, native downloaded results, print derivatives and review boards. Inspect `first-reference-review.jpg`, `remaining-review.jpg` and `solo-landscape-review.jpg` alongside the fictional inputs. The final case was checked at full composition size and in native detail crops. The reference improves the surroundings and framing, but does not eliminate simplified or aligned figures in dense facial regions. The reviewed samples support enabling this initial theme; fidelity and natural crowd distribution remain aesthetic limitations, especially as the number of subjects grows.

The illustrative Lookbook WebP is reduced only for the card, with the complete formation visible. Digital deliveries retain the native master. The source-generation prompts, scene prompt, identity prefix and reference-role prompt are all saved in the repository.

## Automated verification

Passed: 334 offline backend tests, the focused PostgreSQL AI/developer/replay/delivery regression suites, 105 frontend unit tests and six Edge browser cases for the seven-theme Lookbook at 1920 × 1080, 1366 × 768 and 1080 × 1920 in English/Turkish. The production build succeeds with an initial-bundle size warning (592.29 kB against the 550 kB warning threshold).

New tests cover isolated identity wording, exact provider input roles, reference validation and replay-key separation, native dimensions/EXIF/metadata, proportional print output, original preservation, complete job snapshots, preview/direct download/LAN QR/cloud upload master selection, and physical/developer print derivative selection. Mock/fake-transport tests cannot establish visual quality.

```powershell
Push-Location backend
..\.venv\Scripts\python.exe -m pytest tests/test_crowd_portrait.py -q
$env:PHOTOBOOTH_RUN_DB_TESTS = '1'
..\.venv\Scripts\python.exe -m pytest tests/test_crowd_portrait_jobs.py -q
Remove-Item Env:PHOTOBOOTH_RUN_DB_TESTS
Pop-Location
npm --prefix frontend run e2e -- --config=playwright.kiosk.config.ts e2e/ai-colour-room.spec.ts --grep 'Crowd Portrait seven-theme'
```

The explicit live harness `scripts/validate-crowd-portrait.py` uses loopback `photobooth_test`, isolated storage, the real queue worker and existing live-test accounting. It enables only this theme in the test database temporarily, restores its previous enabled flag, records attempts before provider execution and disables automatic retries. The narrowly scoped `--approved-extra-solo-landscape` flag allowed only the authorized seventh solo-landscape attempt and cannot permit an eighth attempt. Never delete its ledger to bypass the agreed budget.

After the seventh result, the complete six-case final matrix, 2528 × 1696 solo-landscape master, 1800 × 1200 / 300 dpi print derivative, and rejection of an eighth attempt before any network access were verified.

## Deployment

With the booth idle and stopped, apply migrations through head, rebuild and restart using the normal launcher. New installations seed this entry enabled. To enable an installation that applied the earlier disabled draft, use:

```powershell
Push-Location backend
..\.venv\Scripts\python.exe -m app.manage set-ai-template crowd-portrait --enabled
Pop-Location
```

Use `--disabled` to hide it again. Existing jobs retain their saved prompts, reference hashes, originals and delivery files.
