@echo off
setlocal
cd /d "%~dp0.."
if not exist ".tools\home-kiosk\Booth.exe" (
    powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File ".\scripts\kiosk\build-home.ps1"
    if errorlevel 1 goto failed
)
".tools\home-kiosk\Booth.exe" %*
if not errorlevel 1 exit /b 0
:failed
echo Customer mode could not start. Check the messages above.
pause
exit /b 1
