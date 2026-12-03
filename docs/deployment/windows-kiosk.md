# Windows photo booth kiosk deployment

This package targets a **dedicated Windows 11 Pro, Enterprise, Education or IoT Enterprise booth** with machine-wide Microsoft Edge Stable. Windows Home is unsupported. Do not install it on an everyday development PC. Application code alone does not create an OS kiosk, and the application deliberately reports `os_enforcement: deployment_required`: it cannot attest that Windows or Edge policies are installed.

## Architecture and enforcement boundaries

The existing Angular frontend is served by FastAPI at `http://127.0.0.1:8000`. PostgreSQL, camera workers, local rendering, AI, QR delivery and Windows printing remain in the backend. The backend already binds to loopback, validates request origin/headers, verifies scrypt password hashes and stores only digests of administrator cookies in PostgreSQL.

| Control | Enforcement |
| --- | --- |
| Application settings, camera/QR administration and developer testing | Server-verified administrator password, HttpOnly SameSite=Strict cookie and a server maintenance lease |
| Maintenance inactivity | Server timer and checks on protected API requests; frontend polling never renews the lease |
| Fullscreen, no browser chrome, no usable desktop or application switching | Windows single-app Assigned Access and Edge digital signage kiosk mode |
| DevTools, Inspect Element, page source and remote debugging | Mandatory machine Edge policies |
| External pages, local files, browser internal pages | Mandatory URL block/allow lists, file-dialog policy and Assigned Access |
| Accidental shortcuts and right click | Managed shortcut policy plus application convenience handlers; JavaScript is not a security boundary |
| Desktop troubleshooting/recovery | Separate authenticated Windows maintenance account; never the customer account |

Windows Assigned Access restarts Edge if it closes and keeps the kiosk account restricted after refresh, browser restart and reboot. Edge kiosk mode uses InPrivate, so its session cookies disappear when that browser session closes. In a normal browser, session restoration can retain cookies; a normal browser is not an accepted customer deployment. [Assigned Access overview](https://learn.microsoft.com/en-us/windows/configuration/assigned-access/), [Edge kiosk mode](https://learn.microsoft.com/en-us/deployedge/microsoft-edge-configure-kiosk-mode).

## Prepare accounts, storage and backend startup

1. Create and test a separate, password-protected Windows maintenance administrator account. Keep its password and BitLocker recovery key with authorized personnel. Verify local console sign-in before applying Assigned Access. Leave UAC enabled. Keep physical ports, boot media and firmware controls under operator control.
2. Use a separate **standard local service account**, for example `PhotoBoothService`, for FastAPI. Give it log on as a batch job, camera access, the configured printer, and only the database/storage permissions the booth needs. It must not be a local administrator and must not be the customer account. Deny interactive and Remote Desktop logon to this service account after testing its scheduled task.
3. Deploy the code and virtual environment to an operator-managed directory. The service account needs read/execute access to code, Python, FFmpeg and built Angular assets. Grant it modify access to `PHOTOBOOTH_DATA_ROOT`, including `data/private` for OAuth credentials, and any separately configured sample/replay directories. Administrators and SYSTEM retain control. The customer account must have **no access** to `.env`, database credentials, originals, audit files, OAuth tokens, source code or task definitions; its own Edge profile/download directory is sufficient. Do not grant `Users` or `Everyone` write access to the application directory. Configure ACLs through Windows Security → Advanced and verify effective access for the kiosk account after it is created.
4. Follow the main README to install dependencies, migrate the database, build Angular and create a booth administrator. No additional kiosk dependency or schema migration is needed. The booth administrator password is a different credential from a Windows account password. Use the existing `create-admin` command, which prompts securely and enforces 12–256 characters. Short PINs are intentionally not introduced.
5. Set these values in the protected `.env` before starting the backend:

   ```dotenv
   PHOTOBOOTH_KIOSK_ENABLED=1
   PHOTOBOOTH_KIOSK_ADMIN_IDLE_MINUTES=10
   ```

   Idle time is configurable from 1 to 120 minutes. Keep `scripts/start.ps1` at **one worker**, as supplied. Maintenance leases and the existing device/developer controls are process-local. Do not deploy multiple FastAPI workers or use a development reload server.
6. Configure PostgreSQL to start automatically. In Task Scheduler, create an operator-owned `PhotoBooth Backend` task: trigger **At startup**, run as the service account **whether the user is logged on or not**, leave **Run with highest privileges** unchecked, and store its password using the Windows task dialog. Select **Do not start a new instance**, disable the execution time limit and battery stop conditions, and configure restart on failure every minute. The action is 64-bit Windows PowerShell with arguments:

   ```text
   -NoProfile -NonInteractive -WindowStyle Hidden -File "C:\Projects\local-first-ai-photo-booth\scripts\start.ps1"
   ```

   Adjust the absolute deployment path and set **Start in** to the deployment root. Enable task history and configure protected backend log collection for operations. Start the task and verify `/api/health/ready`, camera preview/capture and physical printing **under that account**. WPD, DirectShow and printer drivers must be validated in the actual noninteractive task context. If a vendor driver requires an interactive session, resolve that deployment limitation before using the kiosk; do not run the backend in the restricted customer account or add a desktop shell as a workaround.
7. Complete Google Drive consent from a trusted maintenance browser before customer operation. Its API calls and AI requests run in the backend, so customer Edge needs no Internet allowlist exceptions. Phone QR URLs open on the phone. Protect the optional LAN QR listener using its existing private-network configuration; never bind the main administrative API to the LAN.

## Install Windows and Edge restrictions

Review these versioned files before applying them:

- `scripts/kiosk/assigned-access.xml`: creates an automatic, dedicated **standard** Windows customer account and assigns only Edge. It launches `/session` fullscreen without address bar, tabs or navigation chrome. It retains the default Ctrl+Alt+Delete Windows recovery sequence. There is no secret key combination used as authentication.
- `scripts/kiosk/edge-policies.json`: mandatory HKLM policies, not browser preferences. DevTools is disabled with `DeveloperToolsAvailability=2`; remote debugging is disabled separately. The DevTools URL allowlist is cleared because it can override the global setting. Only `http://127.0.0.1:8000/` is allowed for customer navigation. Do not add wildcard hosts, `file:`, external protocols or `view-source:` exceptions.
- `scripts/kiosk/Install-Kiosk.ps1`: applies the policies and Assigned Access through the Windows MDM Bridge. It refuses an existing kiosk configuration and protects a rollback snapshot under `%ProgramData%\PhotoBoothKiosk` for SYSTEM and Administrators only. If application fails midway, restrictions can be partially applied; use that recovery package before retrying.
- `scripts/kiosk/Restore-Kiosk.ps1`: removes this Assigned Access configuration and restores only the Edge policy values managed by this package. It refuses to replace an Assigned Access configuration changed by another authority. It leaves the protected backup in place.

Microsoft requires the MDM Bridge device configuration to run as **LocalSystem**, which is stronger than an elevated administrator prompt. From the Windows maintenance account, use your organization's approved SYSTEM execution tool. Microsoft's documented testing method is Sysinternals PsExec (`psexec.exe -i -s powershell.exe`) from an elevated terminal. In that LocalSystem 64-bit Windows PowerShell, run:

```powershell
Set-Location C:\Projects\local-first-ai-photo-booth
.\scripts\kiosk\Install-Kiosk.ps1 -WhatIf
.\scripts\kiosk\Install-Kiosk.ps1
```

Review and confirm the concrete machine-level change. Reboot after installation. The kiosk account is provisioned by Assigned Access and automatically signs in. Verify its standard-user status and ACLs before admitting customers. [Microsoft Assigned Access deployment and SYSTEM requirement](https://learn.microsoft.com/en-us/windows/configuration/assigned-access/configure-single-app-kiosk), [configuration XML](https://learn.microsoft.com/en-us/windows/configuration/assigned-access/configuration-file).

For Intune-managed booths, deploy the same XML as a string to `./Vendor/MSFT/AssignedAccess/Configuration` and the equivalent mandatory device Edge policies through Intune. Use one provisioning authority; do not mix local script changes with conflicting MDM/GPO policies. Check for policy conflicts and higher-priority DevTools allowlists. Inspect `edge://policy` from a supervised maintenance session **before** enabling the final internal-URL blocklist, or use the organization's device policy reports; that page is deliberately blocked in the customer account. The installer submits configuration, it does not certify its effective enforcement.

All Edge profiles on this dedicated machine receive these machine policies, including profiles in the Windows maintenance account. No Microsoft browser sign-in or customer-created profiles are permitted. Windows administrators can recover policies; the web application cannot change them. [DevTools policy and precedence](https://learn.microsoft.com/en-us/deployedge/microsoft-edge-policies/developertoolsavailability), [shortcut policy](https://learn.microsoft.com/en-us/deployedge/microsoft-edge-policies/configurekeyboardshortcuts), [configurable command names](https://learn.microsoft.com/en-us/deployedge/edge-learnmore-configurable-edge-commands).

## Operator workflow

Open **Administration → Kiosk authorization → Unlock Kiosk**. Enter the existing booth administrator username/password. Invalid attempts leave the application locked; both `/api/admin/login` and `/api/admin/kiosk/unlock` use the same password verifier and shared eight-attempt/minute throttle. No password/PIN or bearer token is stored in frontend JavaScript or local storage.

Successful authentication opens application administration and displays **Unlocked · Administrator mode** on every route, with a visible **Lock Kiosk / Return to Customer Mode** button. The cookie is HttpOnly, SameSite=Strict, scoped to `/api/admin`, and session-only in kiosk mode. The backend retains only one authorized maintenance digest; another successful login replaces it. No maintenance grant survives backend restart, even if an old database login/cookie is replayed. Cookie expiry has an absolute four-hour limit. These HTTP cookies are appropriate only on the loopback deployment; add HTTPS and Secure cookies before any separate remote-administration design.

Trusted input renews the idle lease, at most once per 15 seconds. Polling, camera requests and customer sessions do not renew it. Server checks reject expired credentials even if JavaScript is stopped. Relock disables developer mode and cancels active test sessions; normal customer sessions and their photos are preserved. A relock cannot cancel a physical print already handed to Windows or recall a provider request already sent; do not leave maintenance work in flight.

The return button revokes the maintenance lease, clears the admin cookie, disables temporary developer controls, returns directly to `/session` and restores the application's customer input handling. Edge and Windows restrictions have remained in force throughout. Browser Back or a direct `/admin` visit exposes only the authentication gate; the protected APIs still require authorization. No automatic browser idle reset is configured, so a long photo/AI session is not closed mid-operation.

For desktop configuration or troubleshooting, first authenticate in the app, then use **Ctrl+Alt+Delete** to leave the Assigned Access session and sign in with the separate **Windows maintenance account**. A customer pressing that sequence can reach Windows sign-in, but cannot reach a desktop without a Windows credential. The application password does not elevate Windows rights. After desktop work, lock the application, sign out of the Windows maintenance account, and return to the Assigned Access customer account (or reboot). A web button in an unrestricted administrator desktop cannot turn that desktop session into Assigned Access; returning to the Windows customer account is required.

## Downloads, QR, printing and testing

Normal photo capture, frame selection, previews, AI, download URLs and QR/print APIs are unchanged. Local JPEG downloads are allowed with SmartScreen protections; prompting for a save location and file dialogs are disabled. Edge saves into its kiosk download directory and removes kiosk downloads on browser exit. Downloads are on the terminal; use QR for customer phone delivery. Saved originals remain in backend storage according to the existing retention rules.

Browser page printing and Ctrl+P are disabled. **The booth Print photo button still uses the existing backend Windows print queue**, so no browser print dialog or arbitrary filesystem picker is needed. Validate a physical print from each supported workflow on the target account/hardware.

File-dialog policies also affect administrator photo imports and Google Drive interactive consent in Edge. For tasks requiring a picker or external consent, use a trusted maintenance browser from the Windows maintenance account under operator supervision, or place developer sample files in the configured protected directory and use the existing sample picker. Do not weaken the customer's Edge allowlist or enable customer file dialogs for setup convenience. [Edge kiosk downloads and dialog limitations](https://learn.microsoft.com/en-us/deployedge/microsoft-edge-configure-kiosk-mode).

## Recovery and audit

Keep a tested Windows maintenance account, BitLocker recovery key and deployment recovery package available to authorized personnel outside the booth. If the web admin password is lost, use the protected local `python -m app.manage create-admin recovery-operator` command from the Windows maintenance account; the command securely prompts for a new independent account. Remove obsolete administrator accounts through the operator's controlled database procedure after verifying recovery access. There is no default password or hidden web bypass.

To remove this deployment for authorized system maintenance, sign out of the kiosk and sign in to the Windows maintenance account. Run the protected recovery script from a LocalSystem 64-bit PowerShell session:

```powershell
& "$env:ProgramData\PhotoBoothKiosk\Restore-Kiosk.ps1" -WhatIf
& "$env:ProgramData\PhotoBoothKiosk\Restore-Kiosk.ps1"
```

Reboot and verify the restored policy values. Keep the booth unavailable to customers until kiosk enforcement is reinstalled and retested. To redeploy, archive the old protected backup through your normal administrator process; the installer deliberately refuses to overwrite it. If using MDM, recover by removing/reapplying the original MDM profile instead. If Windows sign-in itself is unavailable, use the organization's Windows/BitLocker recovery procedure; the web app provides no OS recovery backdoor.

`PHOTOBOOTH_DATA_ROOT/kiosk-audit.jsonl` records timestamped successful/failed unlocks, throttling, explicit relock and inactivity relock. Successful unlocks include the administrator UUID. Records never contain passwords, cookies, token digests, photo contents or submitted usernames. The normal server log also records event names. A successful unlock fails closed if its local audit write fails. Revocation happens before relock cleanup/audit, so a cleanup failure cannot preserve the maintenance grant. Protect and collect these files with the service account ACLs, monitor disk space, and rotate/archive them according to local retention policy. Abrupt power loss may lose buffered filesystem writes; this local log is not a remotely tamper-proof audit service.

## Deployment acceptance checklist

Automated application tests cannot prove Windows policy enforcement. Complete these checks at the **physical console** on each target image; repeat after Windows/Edge/driver updates:

- Reboot without an operator sign-in: the backend task starts and the dedicated customer account opens the booth fullscreen. Test startup ordering; if Edge starts before the backend is ready, use the supervised recovery workflow to relaunch the customer session and adjust startup timing before deployment.
- Verify no desktop/taskbar or usable task switching: Win, Win+R, Win+E, Alt+Tab, Win+Tab, Ctrl+Shift+Esc, Alt+F4, Ctrl+W and touch edge gestures. Closing/crashing Edge must restart the Assigned Access application, not show Explorer.
- Check F11/F12, Ctrl+Shift+I/J/C, Inspect Element, page source, remote debugging, right click and Shift+F10. Confirm effective mandatory DevTools policies, including no overriding allowlist.
- Attempt Ctrl+L/O/S/P/J/H/T/N, Alt+D/F, F1/F5 and file/edge/chrome/view-source/external URLs. Verify no arbitrary file picker, download opener, external protocol application or alternate browser becomes available.
- Confirm Ctrl+Alt+Delete leads to Windows authentication and never grants an unauthenticated desktop. Verify maintenance credentials work and customer/service accounts are not administrators.
- Check direct `/admin` navigation, repeated wrong passwords, throttling and an old cookie after relock/restart. Verify only the login gate appears and all camera, QR and developer administration APIs reject unauthorized requests.
- Unlock, change camera/QR settings, test without hardware using existing developer tools, then manually relock and let an inactive maintenance session expire. Confirm the banner disappears, temporary test mode stops and `/session` opens.
- In **locked customer mode**, exercise Single Photo, all multi-photo layouts, frame selection, previews, JPEG download, local/cloud QR on a phone and actual printing. Check both Nikon and Logitech paths. Keep AI external uploads under the existing consent controls.
- Refresh and restart Edge while locked and while in maintenance. Restart the backend while a maintenance cookie exists. Windows restrictions must remain, and a new backend/browser kiosk session must require new application authentication.
- Disconnect the camera/network/printer and stop the backend: errors must stay inside the kiosk. Test offline recovery and backend task restart. Validate file-dialog restrictions, JPEG download behavior and driver operation on the actual installed Edge/Windows image before public use.
