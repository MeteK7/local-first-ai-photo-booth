# Limited Edition verification

## Implementation and release status

`limited-edition` is named **Limited Edition** in English and **Sınırlı Üretim** in Turkish. It is appended after existing AI themes. Following the successful targeted recheck, migration `20261212_23` seeds the theme enabled and adds `ai_jobs.locale`, defaulting existing jobs and older clients to English. The filter was enabled on the local booth on 2026-12-12 after its active session finished and all AI/print queues were idle. The operating `photobooth_dev` database is now at `20261212_23`, and the booth was restarted through the normal launcher. Database/storage readiness, both localized photographic previews, the configured SVG thumbnail and all eight visible themes were verified successfully.

The initial six explicitly approved paid attempts were completed without automatic retries. A Turkish solo-landscape result cropped the top of the package and added English badge words. After the prompt was tightened, the user explicitly approved one additional targeted call. That seventh result passed: the complete package and hanging tab are visible, the title reads **SINIRLI ÜRETİM**, and the badge contains only **1/1**. The figure remains recognizable, fully visible and physically sculpted, with separate accessory compartments. Seven paid attempts were used in total; no further paid attempt is authorized.

## Prompt and processing

The full base scene prompt is in `backend/migrations/versions/20261212_23_limited_edition.py`. It describes an actual manufactured collectible, molded and subtly painted facial sculpting, miniature clothing, subtle articulation, full figures, complete cardboard/plastic blister packaging, restrained reflections and a clean studio setting. Every source person gets a distinct compartment in a single collector set. Visible objects are preferred for accessories; where evidence is absent, neutral collector display items are used without inferring a profession, personality or hobby. Accessories are requested in three to five separate molded compartments for the whole set.

`backend/app/limited_edition.py` supplies three additions to the saved job prompt:

- An isolated identity prefix preserving likeness and clothing while requiring manufactured miniature materials. The shared living-skin instruction is not prepended to this theme; all other identity prefixes remain unchanged.
- Canvas-specific framing. Landscape asks for an actual wide horizontal package, rather than cropping a tall card. Following the user's margin correction, both orientations use a frontal package whose straight outer edges coincide with the canvas boundaries. Background is permitted only in the small cutouts at the natural rounded corners. Figures, accessories, hanging slot and lettering fit inside the package using internal design spacing; printer margins are handled by the existing print configuration.
- Exact localized text from the shared catalogs: **LIMITED EDITION / 1 OF 1** in English; **SINIRLI ÜRETİM / 1/1** in Turkish. The badge must contain only the requested edition number, without English decorative words. The selected locale and complete prompt are saved before queue execution, so retries, session reloads and developer replay preserve the generated text language. Reusing a Limited Edition request ID with a different locale returns a conflict.
- Check Turkish title letterforms, not just recognizable words: all three I letters in **SINIRLI** must be plain dotless capitals (`U+0049`). **ÜRETİM** retains Ü and dotted capital İ (`U+0130`). The generation prompt explicitly distinguishes these glyphs; generated lettering can still be wrong and needs visual inspection. Saved results and their prompt snapshots retain their original lettering and instructions.

Generation uses the configured model with its existing 2K request and EXIF-aware or customer-selected print orientation. No style reference, crowd logic, cutout pipeline, custom toy renderer or text-overlay system is used. The complete-prompt option prevents the provider from adding conflicting skin instructions. Each returned image is normalized to a metadata-free high-quality JPEG at native dimensions for preview, direct download and both QR delivery modes. A separate 1200 × 1800 or 1800 × 1200 / 300 dpi print derivative uses existing normalization and print routing. Original photos are retained unchanged.

The Lookbook has language-specific photographic examples, a language-neutral SVG fallback and full-package `contain` display. The catalog accommodates eight themes on the existing screen sizes. Selecting a theme or changing language does not generate an image.

## Paid visual review on 2026-12-12

The sources were the existing fictional solo portrait and the fictional couple/four-person fixtures already in the repository. No customer photograph was uploaded.

| Attempt | Source | Format | Language | Finding |
| --- | --- | --- | --- | --- |
| 1 | Solo | Portrait | English | Recognizable molded miniature, articulation, full figure, complete package, separate accessory compartments. Added a small meaningful collector badge caption. |
| 2 | Solo | Landscape | Turkish | Likeness and localized main title retained; top cardboard edge/hanging tab cropped and extra English badge words appeared. Fails framing and text requirements. |
| 3 | Couple | Portrait | Turkish | Two recognizable separate figures, rust/navy outfits and glasses preserved, complete package and localized title/number. |
| 4 | Couple | Landscape | English | Both full figures and accessory compartments retained in a complete pack. |
| 5 | Four-person group | Portrait | English | Four distinct full-body figures with individual clothing and compartments. Model included six display accessories rather than the approximate three-to-five target. |
| 6 | Four-person group | Landscape | Turkish | All four figures and original clothing colours retained, complete wide package and localized title/number; edition badge was repeated. |
| 7 | Solo | Landscape | Turkish | Revised prompt: full wide package, all edges/hanging tab and full figure visible; exact Turkish title and number-only badge without English filler. |

The revised canvas-specific framing and stricter badge wording were tested live in the seventh targeted attempt. The entire initial matrix was not regenerated after that targeted correction. Model variation in exact lettering, accessory count and likeness remains a limitation, especially in larger groups.

## Outer-margin correction

The subsequent customer examples `8ef0251f-cc5a-429e-88b6-34d6b27c02e4.jpg` and `337469b9-18d3-4ac0-a24f-631881e087ac.jpg` showed unnecessary background bands around the package. These came from the earlier explicit background-margin / 80%-canvas instruction, rather than the printer. The current framing prompt removes that instruction and requests edge-to-edge packaging with only rounded-corner cutouts.

Migration `20261212_24` replaces the shipped Limited Edition base prompt's external studio/print-margin paragraph, preserving operator edits outside that exact wording. The runtime framing instruction is also updated. Existing saved jobs and photographs retain their snapshots and files. The correction applies to newly requested generations; printer settings, output sizes, QR delivery and other themes are unchanged. No additional paid generation was made for this prompt-only correction.

The correction was applied to the idle local booth on 2026-12-12. Operating schema `20261212_24`, enabled theme state, removal of the old margin wording, both runtime orientation instructions, and database/storage readiness were verified after the normal restart. The 38 focused provider/prompt checks and four localized orientation database cases passed. Visual adherence of future model outputs has not been confirmed by another paid generation.

The ignored `.tools/limited-edition-review/` folder retains all seven native results, their ledger, separate print derivatives and the boards `turkish-review.jpg`, `sets-review.jpg` and `framing-recheck.jpg`. The selected portrait previews are saved locally in `frontend/src/assets/ai-examples/` with provenance in that folder's README.

## Validation

The complete offline backend suite passed 338 tests before the final framing refinement; its five focused Limited Edition tests pass with the refinement. The initial database checks passed 24 tests across Limited Edition, Crowd Portrait and existing AI jobs, and the four localized Limited Edition cases pass with the updated framing. Frontend unit tests pass 107 cases. The production build succeeds with the existing initial-bundle warning (592.52 kB against the 550 kB warning threshold).

New coverage verifies English/Turkish request payloads and title instructions, isolated material identity, source-only provider inputs, native master and standard print dimensions, both orientations, prompt/language persistence, request-id language conflicts, complete package preview display and localized fallback behavior. Existing QR/download/print resolver tests cover the reused native-master and derivative path.

```powershell
Push-Location backend
..\.venv\Scripts\python.exe -m pytest tests/test_limited_edition.py -q
$env:PHOTOBOOTH_RUN_DB_TESTS = '1'
..\.venv\Scripts\python.exe -m pytest tests/test_limited_edition_jobs.py tests/test_crowd_portrait_jobs.py tests/test_ai_jobs.py -q
Remove-Item Env:PHOTOBOOTH_RUN_DB_TESTS
Pop-Location
npm --prefix frontend test
npm --prefix frontend run build
npm --prefix frontend run e2e -- --config=playwright.kiosk.config.ts e2e/ai-colour-room.spec.ts --grep 'Limited Edition eight-theme'
```

The six-case Edge check uses offline API fixtures at 1920 × 1080, 1366 × 768 and 1080 × 1920 in English and Turkish. It checks the eight-theme layout, complete product preview, explicit creation, selected locale and print-format payloads.

All six Edge cases passed and their landscape/portrait screenshots were inspected. The 53 existing AI/Crowd Portrait/developer/replay/delivery database regressions also passed. All six native master sizes and standard-size / 300 dpi print derivatives were verified, the six-attempt guard rejects another call before network access, and the unchanged operating booth still reports database/storage readiness.

The explicit live harness `scripts/validate-limited-edition.py` uses loopback `photobooth_test`, isolated storage, consent and the actual queue worker. The separately approved allowances are recorded in its review manifest and apply only to that process; it does not edit `.env` or the operating booth's limits. The scoped `--approved-framing-recheck` flag allows only the separately approved seventh Turkish solo-landscape attempt. Attempts are recorded before provider execution, automatic retries are disabled and the ledger blocks an eighth call. Keep the ledger; do not delete or reset it to evade the budget.

## Deployment

The targeted Turkish solo-landscape recheck has passed and deployment is complete. For another installation, stop an idle booth, apply migrations through head, use the verified frontend build, enable this entry if needed and restart through `scripts/start.ps1`:

```powershell
Push-Location backend
..\.venv\Scripts\python.exe -m app.manage set-ai-template limited-edition --enabled
Pop-Location
```

Use `--disabled` to hide the theme. Existing saved photos, themes, consent and delivery controls retain their normal behavior.
