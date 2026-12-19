# Internet Café 2005 verification

`internet-cafe-2005` is named **Internet Café 2005** in English and **İnternet Kafe 2005** in Turkish. Migration `20261214_29`, following `20261213_28`, adds the enabled theme at the end of the existing catalog. Its scene prompt is frozen in the migration and remains editable through `set-ai-template`. The Lookbook uses the bundled `internet-cafe-2005.svg` illustration through the existing catalog thumbnail path.

## Scene requirements

The scene centers on 2005 within the approximately 2000–2010 period. It recreates an ordinary, occupied Turkish internet cafe or computer lab with CRT monitors, wired peripherals, desktop towers, practical cabling, worn desks and simple office chairs. Screen content varies naturally between early chat/contact lists, browsers, forums, period games, desktops and idle screens. Repeated applications and Windows XP wallpapers, dominant branding and showroom arrangements are explicitly discouraged.

The instructions preserve every photographed person's identity and age, support groups, adapt modern clothing/accessories to the period and replace the original surroundings. The photographic treatment evokes a consumer compact-camera snapshot with fluorescent light, CRT glow and restrained direct flash, while keeping faces clear for printing. Modern devices, flat-panel monitors, RGB equipment, contemporary software, cinematic grading and themed-exhibition styling are excluded.

## Local verification

Automated checks must use Mock with external HTTP blocked. Only the guarded `photobooth_test` database should be migrated during tests. Check the seeded bilingual catalog entry and SVG response, then request `theme_id: "internet-cafe-2005"` in both `3:2` and `2:3`. Confirm the saved prompt includes the ordinary identity prefix and the complete scene instructions, with no selected year or style-reference image. The ordinary consent, quota, job, download, QR and print paths apply. Mock verifies this workflow but does not demonstrate the actual visual transformation.

In the Lookbook, switch between English and Turkish, select the card and confirm no year slider appears. Selecting the theme or changing language must not generate a photo. Check the catalog with ten enabled themes at the supported desktop and portrait kiosk sizes and the narrow-screen fallback. Disable and re-enable the theme with the existing CLI to confirm it remains operator configurable.

For visual acceptance, review generated single-person and group results in portrait and landscape: identities must remain recognizable, all visible objects must fit the period, the screens must differ, and the image must feel like an ordinary photograph taken around 2005. Look specifically for modern phones or wearables carried over from the source, thin screens, repeated chat windows/wallpapers, excessive logos and a staged nostalgic display. A live generation is needed to assess these visual properties.

Verified locally on 2026-12-14:

- 28 existing backend AI/job/localization tests and 41 Lookbook/AI photography component tests passed.
- The new migration was applied only to the guarded `photobooth_test` database. A Mock smoke check passed for both English/landscape and Turkish/portrait: catalog names, SVG delivery, full saved prompt, idempotency, completed preview/download dimensions and 300 dpi metadata, original preservation and disable/re-enable behavior. Schema readiness matched the new revision.
- Eight headless browser checks passed across 1920 × 1080, 1366 × 768, 1080 × 1920 and 390 × 844, in both languages. The ten-card kiosk views fit within the viewport, captions fit, the new thumbnail renders, selection shows no year slider and sends no generation request, and narrow screens retain vertical scrolling without horizontal overflow. All API routes were mocked and external requests were blocked.
- The production frontend build passed with a bundle-budget warning: the initial bundle is 632.31 kB against the 550 kB warning threshold. The Python syntax, single Alembic head and diff whitespace checks passed.

The operating booth database was not migrated, and no live AI generation was made. Visual acceptance remains outstanding.

## Rollout

With the booth stopped, run from the repository root, then restart through the normal launcher:

```powershell
.\.venv\Scripts\python.exe -m alembic -c .\backend\alembic.ini upgrade head
npm --prefix .\frontend run build
```

The frontend grid uses narrower columns on short landscape screens and four columns on wide portrait screens when ten or more themes are present. No provider configuration changes are required. To hide the theme later, run from `backend`:

```powershell
..\.venv\Scripts\python.exe -m app.manage set-ai-template internet-cafe-2005 --disabled
```

Use `--enabled` to restore it. Saved results retain their original prompt snapshots.
