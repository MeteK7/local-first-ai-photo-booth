@echo off
setlocal
title Photo Booth
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0start-booth.ps1" %*
if not errorlevel 1 exit /b 0
echo.
echo Photo Booth could not start. Check the messages above.
pause
exit /b 1
