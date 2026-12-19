@echo off
setlocal
title Photo Booth - Desktop Setup
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0scripts\install-desktop-shortcut.ps1"
if errorlevel 1 goto failed
echo.
echo Setup complete. Use Photo Booth to start and Stop Photo Booth to stop.
pause
exit /b 0
:failed
echo.
echo Desktop setup failed. Check the messages above.
pause
exit /b 1
