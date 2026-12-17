# Local Photo Booth

The photo booth runs Angular, FastAPI and PostgreSQL on the booth computer. The Windows prototype connects to a physical Nikon D5600 through Windows Portable Devices, supports a Logitech HD Webcam C270 backup, and offers Single Photo and Multi-Photo Studio.

Run the commands below from `C:\Projects\local-first-ai-photo-booth` in PowerShell. Use x64 Python 3.15. The project environment was verified with Python 3.15.2. The application requires a running local PostgreSQL server.

## Install the application dependencies

If `.venv\Scripts\python.exe` already exists, check its version and dependencies. If it reports Python 3.15 and the dependency check succeeds, continue to PostgreSQL setup.

```powershell
.\.venv\Scripts\python.exe --version
uv pip check --python .\.venv\Scripts\python.exe
```

For a fresh checkout, use [uv](https://docs.astral.sh/uv/) to create the environment and install the locked packages. If `.venv` uses another Python version, back it up before creating the new environment.

```powershell
uv venv --python 3.15 .venv
uv pip sync --python .\.venv\Scripts\python.exe .\backend\requirements.lock.txt
```

The source package includes the verified Angular build. To rebuild it, use npm with Node 24.15 or newer within the Node 24 series:

```powershell
npm --prefix .\frontend ci
npm --prefix .\frontend run build
```

The Python input constraints are in `backend/requirements.in`. The locked versions were verified on Windows x64 with Python 3.13.18 and again with Python 3.15.2.

## Set up local PostgreSQL

From the application root, run the following one-time provisioning step in your own PowerShell terminal. Substitute your local PostgreSQL administrator account for `postgres` if needed. The first prompt is for the PostgreSQL administrator. The second prompt asks you to choose a new password for the dedicated application role. Keep both out of chat, shell command arguments, and shared logs.

```powershell
psql -X -W -h 127.0.0.1 -U postgres -d postgres -f .\scripts\provision-postgres.sql
```

The script creates `photobooth_app`, `photobooth_dev` and `photobooth_test`. It stops if any of those names already exist. If setup was interrupted, inspect which project objects were created before retrying. Copy `.env.example` to `.env` and set `PHOTOBOOTH_DB_PASSWORD` locally to the application-role password. Quote a password containing spaces or comment characters according to dotenv syntax. Do not use the PostgreSQL administrator password in `.env`.

```powershell
Copy-Item .env.example .env
# Edit the role password before running these commands.
.\.venv\Scripts\python.exe -m alembic -c .\backend\alembic.ini upgrade head
Push-Location backend
..\.venv\Scripts\python.exe -m app.manage create-admin operator
Pop-Location
.\scripts\start.ps1
```

Open http://127.0.0.1:8000/ for the booth or http://127.0.0.1:8000/admin for administration. The admin command prompts for a distinct booth administrator password and saves its scrypt hash. Use `/api/health/live` to check the process and `/api/health/ready` to check schema and storage readiness.

## Dedicated customer kiosk

**Administration → Kiosk authorization** shows Locked / Unlocked and requires the existing administrator password to unlock maintenance controls. Administrator mode has a visible return-to-customer button on every screen and automatically relocks after 10 minutes without administrator input (configure `PHOTOBOOTH_KIOSK_ADMIN_IDLE_MINUTES`, 1–120). Locking returns to `/session`, revokes maintenance authorization and disables temporary developer testing. Customer sessions/photos are preserved. Refresh does not remove restrictions; a backend restart invalidates every maintenance grant. Unlock attempts are recorded without credentials in `data/kiosk-audit.jsonl`.

**Customer mode on Windows 11 Home x64** runs the booth in a private WebView2 window on a separate Windows desktop. After setup, double-click **Install Desktop Shortcut.cmd** once, then use **Photo Booth** on the desktop to start both the server and customer mode. No terminal or Visual Studio Code is needed for daily use. The original manual launch commands remain available. Read the [Home launch and recovery instructions](docs/deployment/windows-home.md) before switching. The regular browser's lock button only controls booth administration.

For managed Windows editions, follow [Windows kiosk deployment](docs/deployment/windows-kiosk.md) for Assigned Access, a dedicated restricted account, automatic backend startup and machine-wide Edge policies.

## Take a photo

Use a charged battery and connect the D5600 directly to a Windows USB port using a data cable. Extend a retractable lens and set the camera’s mode dial to P, A, S, or M. Insert a writable SD card, select single-shot release and Large JPEG, and close other camera-control applications.

- **Single photo** takes one picture. Use **Download photo** before finishing the session.
- **Multi-Photo Studio** opens **Signature Strip** in the Classic Collection. Choose 2–6 photos and a vertical, horizontal, or grid layout. The Creative Collection offers **Between Frames** for two or three contrasting portraits, **Motion Study** for guided poses in three editorial layouts, and **Mini Scene** for a four-photo storyboard. In Motion Study, **Contact Stack** and **Match Cut** take four photos, and **Ascending Cut** takes four to six. Choose **Continue to camera** to start. Reopen an interrupted session to continue from its saved photos. The finished composition can be previewed, downloaded, sent to a phone, or printed.

**Time Sculpture** is available for fixed-camera setups. Set `PHOTOBOOTH_TIME_SCULPTURE_ENABLED=1` in the project’s `.env` and restart the booth. Use an evenly lit, clear background, fixed landscape framing, and fixed exposure, focus, and white balance. Capture the empty scene, then place the same subject fully inside each marked area in turn. If the scene fails the compositing checks, the booth presents the three poses as a sequence.

The D5600 saves each exposure on its SD card. The booth copies each original JPEG to the local originals folder and saves the composed filmstrip separately.

Multi-Photo selection uses equal-width desktop columns: collections, templates and capture settings on the left; the selected composition and its description on the right. The catalog scrolls independently while the preview stays visible. **Back to welcome** is left of **Continue to camera** below the preview. All thirteen New Year templates and all three Motion Study layouts remain available, including their existing photo-count controls. Smaller displays stack the columns and keep the catalog height bounded.

For a camera-free booth check, set `PHOTOBOOTH_CAMERA_ENABLED=0` for the server process. See `docs/testing/stage2-d5600.md` for camera diagnostics and `docs/testing/multi-photo-studio.md` for Signature Strip verification.

## Camera selection and backup

Sign in to **Administration → Camera Settings** and choose **Auto**, **Nikon**, or **Logitech**. Auto is the default: it prioritizes the Nikon D5600 and retries preview or capture on the Logitech HD Webcam C270 if Nikon disconnects, is blocked by its setup, or fails an operation. Forced modes use only the selected device and show a connection/setup message when it is unavailable. The panel refreshes the active camera and status automatically.

The selection is saved atomically in `data/camera-settings.json` (under `PHOTOBOOTH_DATA_ROOT` when overridden) and survives restarting the server. No database migration is needed. Changes apply between camera operations; an in-progress capture returns a busy response so it can finish before changing the selection. Brief Nikon busy states are preserved; a busy status lasting ten seconds triggers Auto fallback.

The C270 uses a locally installed **FFmpeg with DirectShow support**, selected by its exact device name, so another webcam or virtual camera is not used accidentally. FFmpeg is already installed on the development workstation. On another booth, install it and add its `bin` folder to PATH, or set `PHOTOBOOTH_CAMERA_FFMPEG_PATH` to its full executable path and restart the server. Its [DirectShow input documentation](https://ffmpeg.org/ffmpeg-devices.html#dshow) describes device enumeration. If Windows lists the C270 under a generic name, run FFmpeg with `-list_devices true -f dshow -i dummy` and set `PHOTOBOOTH_CAMERA_LOGITECH_DEVICE` to the C270 video entry’s exact alternative name. Check Windows camera privacy permissions and close other apps using the C270. Both preview and capture use native **1280 × 720 JPEGs**; captures wait for a new frame. Customer storage, composition, downloads and printing use the existing paths. Nikon still uses its original autofocus, SD-card capture and full-resolution USB transfer.

While using the backup, the booth checks Nikon again after about five seconds. These checks run in its separate worker, verify status and a live frame, and release the probe before promoting Nikon between requests. A stalled Nikon probe does not block Logitech preview or capture. Camera workers have bounded timeouts and restart after transport failures; the webcam stream stops when idle. A Windows job object also ends FFmpeg if its worker is forcibly terminated. See `docs/testing/camera-fallback.md` for verification.

## Use Creative Studio

Take a **Single photo** and use **Classic** to choose **Portrait Atlas**, **Parallel Portrait**, **The Film Frame**, or **Classic Filter** in **Creative Studio**. The booth prepares these treatments locally in the background while showing the original, and preloads their finished previews for fast first selections. Opening a frame collection also prepares its designs, with the customer's selected design taking priority. Choose **Original** to return to the camera JPEG. The download and print controls apply to the version in the preview. See `docs/testing/creative-studio.md` for the local rendering and verification details.

On desktop, the Classic editor places the independently scrollable frame catalog beside the selected photo in equal-width columns. The preview stays visible while browsing, with download, QR and print actions below it. Smaller screens stack the catalog above the preview and keep the catalog height bounded. Mouse, touch and keyboard scrolling use the same selection and preview behavior.

## Use AI photography

After capturing a single photo, choose **AI photography**, read the external-processing and retention notice, and give consent before choosing a theme. The selected photo alone is sent for editing; the Nikon original is preserved locally. Choose a theme and print orientation, then create a photo. Results can be regenerated within the session limit, revisited, downloaded, shared by the existing phone QR, or printed. **Back to original / Classic** is always available while generation runs. Static frames and creative treatments continue to use the Classic path.

The experience choice presents AI photography with illustrative local theme photographs and a cream Classic Studio card featuring the New Year collection. Choose **Open Classic Studio** to use the existing studio, or **Choose an AI theme** to review consent beside your selected original. The checkbox starts unchecked; agreeing opens **The Lookbook** and does not upload the photo. The Lookbook shows enabled themes with photographic examples, print format and remaining attempts. **Back to experiences** returns to the experience choice; **View original** opens the selected original. Local sample images are fictional, are clearly labelled illustrative, and do not come from customer sessions. The layouts support English and Turkish; no provider, database or print configuration changes are needed.

Generation opens **The Colour Room**, a full-screen photographic waiting experience. Elapsed time comes from the saved job deadline, including after a reload; the moving colours and gently floating original do not represent model progress. **Quiet view** and the browser's reduced-motion setting provide a static experience. The final portrait is revealed only after its preview has loaded and decoded. **Continue to my photo** opens the results gallery with numbered saved-photo thumbnails and the existing download, QR and print controls. **Create another AI photo** opens the Lookbook; only **Create my AI photo** submits the next generation. **Change experience** returns to the experience choice. **Cancel session** stays immediately left of **Finish session**. During generation, **View original** and **Back to Classic** remain available; returning to Classic does not cancel the job. Preview failures can be retried without requesting another generation. This interface change needs no database migration or provider configuration change.

Apply the latest migration, set `PHOTOBOOTH_GEMINI_API_KEY` (or `GEMINI_API_KEY`) locally using a billing-enabled Google AI Studio project, and restart. Never commit or share the key. The default configurable model is `gemini-nano-banana-2.1`, checked against [Google's current image documentation](https://aistudio.google.com/docs/image-generation?generate-content=true). The integration calls Google's stateless REST `generateContent` API using the existing `httpx` dependency and runs on the project's Python 3.15 without adding an SDK dependency.

Without a key, the provider defaults to Mock and the customer AI option is disabled. Loss of connectivity disables new AI requests; Classic remains fully offline. For a deliberate local demonstration, set `PHOTOBOOTH_AI_PROVIDER=mock` and `PHOTOBOOTH_AI_MOCK_PREVIEW=1`. Mock returns a clearly labelled bundled sample after a short delay; it does not edit the customer's face or contact Google. Automated tests force Mock and reject external HTTP traffic.

The default limit is **3 total generation requests per session** (first result plus two regenerations) and **100 per booth day**, using `Europe/Istanbul`. Failed requests consume a session slot. Every provider attempt, including a retry or an uncertain timeout, is recorded without image content and is subject to the daily API-call cap. Queued requests also reserve daily capacity. Configure the limits, timezone, timeout and retry count with the `PHOTOBOOTH_AI_*` variables in `.env.example`. Retries are limited to connection failures and explicit HTTP 429/503 responses; an uncertain read timeout is not automatically repeated. Replaying a request ID does not create another job.

We request **2K**, the smallest supported tier that exceeds the booth's **1800 × 1200** or **1200 × 1800** print dimensions at 300 dpi. The API receives the matching **3:2** or **2:3** ratio (EXIF-aware orientation by default, or the customer's explicit choice). The returned image is center-cropped proportionally to exact print pixels, never stretched; undersized responses are rejected. A metadata-free upload copy has a maximum **2048-pixel long edge**, JPEG quality 90, to retain face detail while reducing Nikon input size. Existing frames could sensibly overlay an AI result with a matching orientation, but some would obscure faces or duplicate an AI background; they are **not applied to AI results**.

Themes are database configuration with English/Turkish names, a prompt, a local SVG thumbnail and an enabled flag. Ten themes are seeded: superhero, scientist, astronaut, red-carpet look, Giant in a tiny world, Time Machine, Crowd Portrait, Limited Edition, Coffee Cup Adventure and Internet Café 2005. Update them with `python -m app.manage set-ai-template ID --name 'English name' --name-tr 'Türkçe ad' --prompt-file prompt.txt --thumbnail scientist.svg --enabled` from `backend`, or use `--disabled`. New theme IDs need all four fields. Every provider request adds identity-preserving instructions and prohibits imitation of other real or famous people. View counts with `python -m app.manage ai-usage --days 1`.

**Internet Café 2005 / İnternet Kafe 2005** (`internet-cafe-2005`) places the photographed people in an everyday Turkish internet cafe around 2005. The prompt calls for bulky CRT computers with independently varied chat, browser and game screens, worn period furniture and a consumer-camera snapshot aesthetic. It excludes modern technology, repeated Windows XP imagery and staged exhibition styling while preserving each person's identity. Migration `20261214_29` adds the enabled catalog entry and bundled SVG thumbnail; the Lookbook displays both names automatically and accommodates ten themes at the supported kiosk sizes. With the booth stopped, apply the latest migration, rebuild the frontend and restart. See [Internet Café 2005 verification](docs/testing/internet-cafe-2005.md).

**Coffee Cup Adventure / Kahve Fincanı Macerası** (`coffee-adventure`) miniaturizes every person in the selected photo into a warm, photorealistic cafe scene centered on a giant coffee cup. The prompt preserves identities, clothing and natural human proportions while allowing varied poses, cup designs, viewpoints and oversized cafe objects. Groups remain together in one scene. The existing coffee sample illustrates the Lookbook card; generation uses the customer's photo without a fixed composition reference. This independent theme uses the standard consent, generation, quota and print workflow. With the booth stopped, apply migration `20261213_26` using `.\.venv\Scripts\python.exe -m alembic -c .\backend\alembic.ini upgrade head`, rebuild the frontend, then restart.

The consent notice discloses processing outside Türkiye and [Google's 55-day abuse-monitoring retention](https://aistudio.google.com/docs/usage-policies). Requests are stateless and contain no conversation history or stored Interactions; this does not remove Google's abuse-monitoring retention. Use a paid project: [Google's terms](https://aistudio.google.com/docs/terms) say unpaid services must not receive personal information. Local originals and results follow the existing operator-managed retention: finishing a session does not delete files. See `docs/testing/ai-photography.md` for setup and verification.

**Time Machine** appears beside the other AI themes after migration `20261201_14`. Select it to reveal a year slider from **1920 to the current year**, with one-year steps and decade shortcuts. The default is **1970**. Clothing, surroundings, lighting and photographic texture are directed by the selected year while preserving the person's face and age. Selecting or adjusting a year does not submit a generation; choose **Create my AI photo** to begin. Saved results and the waiting screen include the chosen year, and the year is restored after reloading. English and Turkish are supported.

Apply the migration with the booth stopped, then restart with the rebuilt frontend:

```powershell
.\.venv\Scripts\python.exe -m alembic -c .\backend\alembic.ini upgrade head
npm --prefix .\frontend run build
```

The API accepts an integer `year` only for `theme_id: "time-machine"`; it is required for that theme. Each job saves the year and the complete photographic instructions, so provider retries and developer replay retain the same era.

### Crowd Portrait

Crowd Portrait uses the user-reviewed complete continuous-gathering prompt and new blue style reference selected after visual review on 2026-12-18. Apply migration `20261218_30` before starting this version. Nano Banana 2.1 remains the shared model for all AI themes. Each new Crowd job sends the actual customer capture as Image 1 and the immutable bundled style JPEG as Image 2; no test portrait or its characteristics are production defaults. The complete catalog prompt already includes source/style roles, so no older Crowd identity or reference text is appended. See [implementation and verification](docs/testing/crowd-new-blue-implementation.md).

The rejected local/sprite renderer remains disabled (`PHOTOBOOTH_CROWD_LOCAL_RENDERER=0`), with its work and findings [preserved](docs/testing/crowd-local-renderer.md). Historical generative references, job snapshots and experimental results remain preserved. Further paid tests or visual changes require a new user decision.

Crowd Portrait is an independent theme that recreates all subjects using individual people on pale open ground. Apply migrations through `20261212_22`; the theme is enabled on new installations following the completed visual review. See [Crowd Portrait verification](docs/testing/crowd-portrait.md) for the results and enable/disable commands. Its complete prompt requires apparent skin and facial detail to consist entirely of people. Reference-assisted jobs snapshot the complete prompt and bundled style reference separately from the customer's original; existing saved jobs keep their original snapshots.

Crowd Portrait keeps the provider's native image dimensions for preview, direct download and both QR delivery modes. A separate 300 dpi JPEG supplies the existing 1200 × 1800 or 1800 × 1200 print path. Existing themes and saved results retain their output handling.

### Limited Edition

**Limited Edition / Sınırlı Üretim** turns each subject into a sculpted miniature collectible in premium original blister packaging, with separate accessory compartments. It uses the normal AI consent, queue, provider, saved-result and delivery workflow. Packaging typography follows the application language at generation time: **LIMITED EDITION / 1 OF 1** or **SINIRLI ÜRETİM / 1/1**. Switching language later does not alter a saved image.

Migration `20261212_23` adds the enabled theme and a saved job language after the completed visual recheck. See [Limited Edition verification](docs/testing/limited-edition.md) for the prompt, findings and deployment status. Digital images retain native dimensions; standard-size print files use the existing print path.

Apply through `20261212_24` for edge-to-edge Limited Edition framing: the package fills the canvas, with background only at its rounded corners. Printer margins remain controlled by the existing printer settings.

## Developer test mode

Apply the new migration once, with the booth stopped:

```powershell
.\.venv\Scripts\python.exe -m alembic -c .\backend\alembic.ini upgrade head
```

Revision `20261201_13` adds test flags and configuration snapshots to existing session, AI-job, usage and print records, plus photo-source, prompt-version and print-startup identifiers. It creates no new tables and leaves existing photos intact. Only the isolated test database is migrated by automated tests; update your booth database using the command above.

Start the booth normally, sign in to **Administration**, and enable **temporary developer mode**. The existing administrator password protects these controls; if you have no account, use the `create-admin operator` command in setup above. Finish or cancel any active session first. Start **Single Photo** to see **Previous capture**, **Sample photo** and **Imported** next to the camera. No camera is required. Sample and imported photos use normal capture storage. Previous capture creates a separate test-session record that reads the existing original JPEG, without copying it. These choices then open the real Classic/AI customer screens. The TEST MODE badge shows the selected source, including inside the waiting/reveal screen.

Migration `20261202_15` adds the shared original-file reference. Apply it with the booth stopped before restarting the updated server. Existing photo records and files stay intact, including copies created before this fix. Reusing a photo no longer adds another JPEG or another entry to the previous-capture dropdown. Previews, Classic/AI processing, replay, downloads, QR and printing resolve the shared file while keeping ownership and jobs attached to the test session.

Configure the following in your local `.env`, then restart and re-enable the Administration toggle:

```dotenv
PHOTOBOOTH_DEVELOPER_AI_MODE=simulate
PHOTOBOOTH_DEVELOPER_SIMULATE_DELAY_SECONDS=5
PHOTOBOOTH_DEVELOPER_SIMULATE_OUTCOME=success
PHOTOBOOTH_DEVELOPER_TIMEOUT_MINUTES=60
PHOTOBOOTH_DEVELOPER_LIVE_DAILY_CAP=10
PHOTOBOOTH_DEVELOPER_REPLAY_ALLOW_LIVE=0
```

- `simulate` uses the existing Mock provider with a 0–120 second delay (default 5). Outcomes are `success`, `failure`, `refusal` and `timeout`. Success returns the existing labelled sample image; it does not edit the selected face. Timeout waits until the displayed maximum wait. No network probe or API request is made.
- `replay` uses an explicitly saved real result. The selected upload photo, theme, model, full prompt, `PHOTOBOOTH_AI_PROMPT_VERSION` (default `1`), aspect ratio and output size must all match. A miss fails clearly. Keep `PHOTOBOOTH_DEVELOPER_REPLAY_ALLOW_LIVE=0` for credit-free testing. Setting it to `1` explicitly permits a Gemini call on a miss, subject to consent and the separate live test cap.
- `live` uses the configured Gemini key and model and can spend credits. Actual calls, including retries and replay fallbacks, share the separate test cap (default 10 per day in the configured AI timezone). Simulations and replay hits still work when that cap is exhausted. Customer AI caps and usage statistics exclude test data.

In **Administration → Developer test mode**, **Reset daily live test-call allowance** restores the live test allowance immediately, including during an idle test session. The remaining count is shown next to the button. Queued live tests still reserve slots. Every reset records its time and administrator in the database; usage history, photos and customer limits are preserved. Resets survive restarts and apply only until the next midnight in `PHOTOBOOTH_AI_TIMEZONE`. Further live calls can spend Gemini credits. Apply migration `20261212_25` with the booth stopped, rebuild the frontend, then restart to enable this control.

The sample picker reuses the bundled portrait, a landscape presentation of that portrait, and the existing group sample. Add your own JPEG, PNG or WebP files directly to `data/developer-samples` (create the folder if needed), or set `PHOTOBOOTH_DEVELOPER_SAMPLES_DIR` to an absolute local folder. Reopen Single Photo to refresh the list. Imported images are limited to 32 MB / 50 megapixels. **Previous capture** lists up to 30 recent saved originals whose files still exist, within `PHOTOBOOTH_DEVELOPER_PREVIOUS_HOURS` (default 24). This eligibility window does not delete files or change customer retention; local originals currently remain until the operator removes them.

To save a real result, open **Administration → Saved replay set**, select the completed Gemini result, inspect its preview and choose **Save this result for replay**. Nothing is saved automatically. Only the chosen result and matching hashes/settings are copied into `data/developer-replay`; the source photo is not copied into the cache. To reproduce it later, reuse that original capture or import its unchanged original JPEG, select the same theme/print format and retain the same model/prompt settings. **Clear replay cache** removes these cache copies, leaving original photos and session results intact; end active sessions first. `PHOTOBOOTH_DEVELOPER_REPLAY_DIR` optionally changes the cache folder.

Test printing writes the selected image to `data/test-prints/<print-job-id>.jpg`. Physical printing requires the separate **Send test prints to the physical printer** switch in Administration and a configured printer. It is off by default and resets when developer mode ends or the app restarts. Test sessions and usage rows are marked as test data and excluded from customer history/statistics; they remain in local storage for inspection.

Turn developer mode off in Administration after finishing the active session. It also turns off after the configured time; an active session can finish before that happens. Mode and physical-print switches are locked during active sessions. Every switch is timestamped in `data/developer-mode.log` and the server log. Every restart starts in customer mode and closes leftover test sessions. Use the normal single-process `scripts/start.ps1` launcher; the temporary switch belongs to that running booth process. With developer mode off, the existing camera, Classic, AI, QR and print behavior applies.

## Download on a phone

Choose **Download on phone** below the original, Multi-Photo Studio composition, or selected Creative Studio treatment. Scan the QR code with a phone on the same Wi-Fi. Each code downloads the version selected when the code was issued. A code expires after 10 minutes by default. Finishing the session keeps the link usable until expiry. Canceling the session invalidates the link.

Set `PHOTOBOOTH_DOWNLOAD_BIND` in the project’s `.env` to the booth’s private IPv4 address and subnet prefix, such as `192.168.1.20/24`. Restart the booth after changing it. The download listener defaults to port 8001. The booth and admin interface use loopback port 8000.

Set `PHOTOBOOTH_DOWNLOAD_TTL_MINUTES` to adjust expiry, or `PHOTOBOOTH_DOWNLOAD_PORT` to select the download port. See `docs/testing/stage4-qr.md` for verification details.

## Google Drive QR downloads

Use **Administration → QR download → Google Drive** to deliver selected photos over the customer's own internet connection. The booth uploads only after the customer reads the sharing notice and chooses **Create QR**. The dedicated Drive folder stays private; individual photos are shared by link with Viewer access. Drive mode stops the LAN download listener and never falls back to it.

With the booth stopped, install the updated locked Python dependencies and apply migration `20261203_16`, then rebuild Angular and restart. Existing LAN mode is preserved by the migration. Complete the dedicated account's Desktop OAuth setup before selecting Drive for customer use; no domain or public callback server is required. See [Google Drive setup and verification](docs/testing/google-drive-qr.md) for the exact steps, manual retention controls, cancellation retries, service limits and outstanding physical-phone checks.

## Print a result

Choose **Copies** and **Print** below the original, Multi-Photo Studio composition, or selected Creative Studio treatment. The booth defaults to one copy and shows the order status. After the job is sent, choose **Print Again** and confirm the new order. If the outcome is uncertain, check the output tray or Windows queue before confirming another order. A confirmed failure before submission can be retried with its original copy count.

Set `PHOTOBOOTH_PRINTER_NAME` in the project’s `.env` to the installed Windows queue name and restart the booth. The Epson L3356 uses `EPSON L3350 Series` on the test workstation. Load **4R photo paper (102 × 152 mm, sold as 10 × 15 cm / 4 × 6 in.)**. In **Administration → Printer Settings**, select the media that is loaded, then choose the print mode and any quality or resolution options the driver offers for that media. **Bordered** fits the entire image centered on the physical sheet. **Borderless** uses the driver’s borderless mode and fills the sheet with a selectable crop alignment. Cut strips use bordered 2 × 6 in. or 6 × 2 in. targets. See [printing setup and verification](docs/testing/stage5-printing.md) for Epson’s separate expansion control and the physical print checks.

## Language

Use **English** or **Türkçe** in the header to switch on any screen. The booth remembers the last customer language in the browser. Administration has its own preference. Phone download errors follow the phone browser’s language and default to English. Newly generated compositions use the selected language when they are requested. Saved JPEGs keep their captions for preview, download, and print.

Angular and FastAPI share the UTF-8 catalogs in `i18n/`. Add a new locale to both catalog registries, then supply every key with the same named placeholders. Use complete phrases for instructions and errors. Review screen fit, dates and numbers, and printed glyphs in the new language. The Python suite checks catalog key and placeholder parity.

When updating an existing booth, apply the current Alembic revision before restarting FastAPI. The migration defaults existing Creative Studio records to English and leaves stored files intact.

For frontend development, keep the API running and use `npm --prefix .\frontend start`. Angular proxies local API requests to port 8000. Set `PHOTOBOOTH_DATA_ROOT` to an absolute path in the local configuration to override the default `data` directory.

## Verify

```powershell
Push-Location backend
..\.venv\Scripts\python.exe -m pytest -m 'not postgres'
$env:PHOTOBOOTH_RUN_DB_TESTS = '1'
..\.venv\Scripts\python.exe -m pytest -m postgres
Remove-Item Env:PHOTOBOOTH_RUN_DB_TESTS
Pop-Location
npm --prefix .\frontend test
npm --prefix .\frontend run build
# Start scripts\start.ps1 in another PowerShell terminal first, using photobooth_test and PHOTOBOOTH_CAMERA_ENABLED=0.
npm --prefix .\frontend run e2e
```

PostgreSQL integration tests use the local `photobooth_test` database and apply the pending migrations. They do not empty or reset databases. Developer-mode tests close leftover active sessions in this guarded test database so global mode switching can be tested. Stop `tests/serve_mock_booth.py` before running backend integration tests: both use the same persistent test queues. For the browser test, set `PHOTOBOOTH_DB_NAME=photobooth_test` in the server terminal and use an isolated `PHOTOBOOTH_DATA_ROOT`. The browser test uses installed Microsoft Edge (set `PHOTOBOOTH_EDGE_PATH` if browser discovery fails), reloads a real customer session, and rejects non-local page requests.

See `docs/decisions/stage1.md` for the application and security boundaries.
