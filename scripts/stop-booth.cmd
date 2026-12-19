@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -WindowStyle Hidden -File "%~dp0stop-booth.ps1"
exit /b %errorlevel%
