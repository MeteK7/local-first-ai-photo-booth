# Manual customer mode on Windows 11 Home

Use this on a supervised, single-screen x64 booth. The launcher creates a separate Windows desktop in the signed-in user's session. It runs a private Microsoft WebView2 window there without Explorer, a taskbar, tabs or an address bar. The original desktop continues running in the background. The launcher makes no persistent changes to Windows accounts, security policy or startup.

## Desktop shortcut (recommended)

After completing the application setup in README.md, double-click **Install Desktop Shortcut.cmd** in the project folder once. It creates **Photo Booth** and **Stop Photo Booth** on the current user's Windows desktop (including a redirected/OneDrive desktop). No administrator privileges or Visual Studio Code are needed. On another booth PC, finish the application setup there and run this installer there too.

Double-click **Photo Booth** to start. A startup window starts the backend in the background if necessary, waits for database/storage readiness, then opens the existing customer kiosk. An already running server is reused; repeated clicks do not start another copy. Startup errors remain visible in the window. Logs for a server started this way are in `.tools\launcher\backend-*.log` and `backend-*.error.log` under the project folder. The launcher uses the existing project `.env`; settings set only in a terminal must be moved to `.env` if they should also apply to desktop launches.

Use **Administration → unlock → Return to Windows** to leave customer mode. The backend keeps running after returning; launch **Photo Booth** again to reopen customer mode. To stop the server, finish all customer work, return to Windows, then double-click **Stop Photo Booth** and confirm. It only stops this project's recognized server on port 8000; it refuses unrelated applications or an open customer kiosk. Windows sign-out or shutdown also ends the background server. Save other work first when signing out. The shortcut does not automatically start at Windows login. Keep the project folder in place; if you move it, remove the old shortcut and run the installer again. To remove the shortcut, delete **Photo Booth** from the desktop.

For an operator check without switching desktops, run `.\scripts\start-booth.cmd -Check`. This also starts the server when needed. Application dependencies, PostgreSQL, and the kiosk prerequisites below must already be installed. The shortcut performs no dependency installation or database migrations; the existing kiosk launcher builds its WebView2 host on first use.

The stop confirmation and result dialogs appear in front with a taskbar entry. The final notice does not hold the start/stop lock; restarting works even before dismissing it. If stopping fails, check `.tools\launcher\stop-booth.log` for the last completed step.

## Manual terminal start and return

1. Save open work. Use a password-protected standard Windows account with only the permissions needed by the booth. Keep the keyboard and other input devices under operator control where possible. Confirm you can sign back into Windows and unlock booth administration before the first handoff.
2. Start the backend as usual. From the project root in PowerShell, run `powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\start.ps1`. Keep that terminal open. If the booth is already running, skip this step.
3. From a second terminal, run `.\scripts\start-home-kiosk.cmd --check`. This loads the booth on an inactive desktop. The first build needs internet access for Microsoft's pinned WebView2 SDK. The PC needs the WebView2 Evergreen Runtime and .NET Framework 4.8. To rebuild after changing the host, close customer mode and run `powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\kiosk\build-home.ps1`.
4. Double-click **scripts → start-home-kiosk.cmd** or run `.\scripts\start-home-kiosk.cmd` without arguments. It checks readiness, loads the welcome page, revokes any prior booth maintenance lease and switches to the customer desktop. Hand over the screen only after the booth appears.
5. For maintenance, open **Administration**, unlock with the booth administrator credentials, then choose **Return to Windows** in the unlocked banner. The host verifies its own private session with the backend, locks booth administration and returns to the original Windows desktop. The backend keeps running. Use **Return to Customer Mode** to stay inside the kiosk. To enter again from Windows, rerun the launcher.

**Emergency recovery** — If the server or browser is unusable, press **Ctrl+Alt+Delete → Sign out** and sign back in to Windows. This closes the entire Windows session, including unsaved work and a manually started backend. Use **Switch user** to reach a separate maintenance account if available. Restart the server and launcher after signing back in. Keep access to a physical keyboard for recovery.

## Scope and physical checks

The host restricts navigation to the local booth, denies new windows and external protocols, disables browser menus, developer tools, default browser accelerators and file-input clicks, and saves local JPEG downloads under `%LOCALAPPDATA%\PhotoBooth\Downloads` with generated names. Those copies persist until removed by the operator. Use the ordinary maintenance desktop for file imports. QR delivery and printing still go through the backend.

Windows Home gives both desktops the same Windows identity. A person who reaches Task Manager, a system dialog or another process may still have that account's permissions. Windows security screens, sign-out, power controls, accessibility tools and physical access remain possible. The launcher supervises the customer window and retries after a crash while it is running. A terminated supervisor, a hung app or a failed desktop switch may require Windows sign-out.

Before admitting customers, test at the physical console with the actual input devices. Check Win, Win+R, Alt+Tab, Alt+F4, Ctrl+Shift+Esc, F12, file shortcuts, touch gestures and any extra monitors. Try an incorrect admin password, then verify both return buttons with valid credentials. Test capture, downloads, QR delivery, printing, server recovery and emergency sign-out. If Windows lets a customer reach system tools, restrict physical input and supervise the booth.
