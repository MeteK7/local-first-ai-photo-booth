# Manual customer mode on Windows 11 Home

Use this on a supervised, single-screen x64 booth. The launcher creates a separate Windows desktop in the signed-in user's session. It runs a private Microsoft WebView2 window there without Explorer, a taskbar, tabs or an address bar. The original desktop continues running in the background. The launcher makes no persistent changes to Windows accounts, shortcuts, security policy or startup.

## Start and return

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
