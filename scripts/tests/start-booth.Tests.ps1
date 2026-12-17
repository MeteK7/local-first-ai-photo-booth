# Offline launcher integration checks. No customer kiosk, camera, database or AI requests.
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$python = Join-Path $projectRoot '.venv\Scripts\python.exe'
$powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$fixture = Join-Path $projectRoot ('.tools\launcher-tests\path with spaces ' + [guid]::NewGuid().ToString('N'))
$null = New-Item -ItemType Directory -Path "$fixture\scripts", "$fixture\.venv\Scripts", "$fixture\frontend\dist\photo-booth\browser", "$fixture\Desktop" -Force
$listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0)
$listener.Start()
$port = $listener.LocalEndpoint.Port
$listener.Stop()
# Only redirect the copied launcher's loopback probes to an isolated fixture port.
$launcher = (Get-Content -LiteralPath "$projectRoot\scripts\start-booth.ps1" -Raw).Replace('8000', [string]$port)
Set-Content -LiteralPath "$fixture\scripts\start-booth.ps1" -Value $launcher
Copy-Item -LiteralPath "$projectRoot\scripts\stop-booth.cmd", "$projectRoot\scripts\start-booth.cmd", "$projectRoot\scripts\install-desktop-shortcut.ps1" -Destination "$fixture\scripts"
Set-Content -LiteralPath "$fixture\.venv\Scripts\python.exe" -Value ''
Set-Content -LiteralPath "$fixture\frontend\dist\photo-booth\browser\index.html" -Value 'fixture'
Set-Content -LiteralPath "$fixture\scripts\start-home-kiosk.cmd" -Value @'
@echo off
echo %*>>"%~dp0..\kiosk-calls.txt"
exit /b 0
'@
Set-Content -LiteralPath "$fixture\server.py" -Value @'
import json, os, pathlib, sys, time
from http.server import BaseHTTPRequestHandler, HTTPServer
root = pathlib.Path(__file__).parent
(root / 'server.pid').write_text(str(os.getpid()))
time.sleep(1)
class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.end_headers()
        self.wfile.write(json.dumps(dict(status='ready', database='ready', storage='ready')).encode())
HTTPServer(('127.0.0.1', int(sys.argv[1])), Handler).serve_forever()
'@
$serverScript = @'
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Add-Content -LiteralPath "$root\server-starts.txt" -Value $PID
& '__PYTHON__' "$root\server.py" __PORT__
'@
$serverScript = $serverScript.Replace('__PYTHON__', $python.Replace("'", "''")).Replace('__PORT__', [string]$port)
Set-Content -LiteralPath "$fixture\scripts\start.ps1" -Value $serverScript

function Assert-True($condition, $message) {
    if (-not $condition) { throw $message }
}

function Invoke-FixtureFailure([string]$evidence, [int]$timeout = 5) {
    $child = Start-Process -FilePath $powershell -ArgumentList @(
        '-NoProfile', '-ExecutionPolicy', 'RemoteSigned', '-File', ('"{0}\scripts\start-booth.ps1"' -f $fixture),
        '-Check', '-StartupTimeoutSeconds', $timeout
    ) -WindowStyle Hidden -RedirectStandardOutput "$fixture\$evidence.stdout.txt" -RedirectStandardError "$fixture\$evidence.txt" -Wait -PassThru
    try { return $child.ExitCode }
    finally { $child.Dispose() }
}

function Stop-FixtureServer {
    $pidFile = Join-Path $fixture 'server.pid'
    if (Test-Path -LiteralPath $pidFile) {
        $fixturePid = [int](Get-Content -LiteralPath $pidFile)
        $process = Get-CimInstance Win32_Process -Filter "ProcessId=$fixturePid"
        # Never stop a process unless its command line belongs to this fixture.
        if ($null -ne $process -and $process.CommandLine.Contains("$fixture\server.py")) {
            Stop-Process -Id $fixturePid -Force
            Start-Sleep -Milliseconds 500
        }
    }
}

try {
    Push-Location $env:SystemRoot
    try {
        & $powershell -NoProfile -ExecutionPolicy RemoteSigned -File "$fixture\scripts\start-booth.ps1" -Check
        Assert-True ($LASTEXITCODE -eq 0) 'Cold startup failed.'
        Assert-True ((Get-Content -LiteralPath "$fixture\kiosk-calls.txt") -eq '--check') 'Check mode was not forwarded.'
        Assert-True ((Get-Content -LiteralPath "$fixture\server-starts.txt").Count -eq 1) 'Expected one backend start.'
        Assert-True ((Get-ChildItem -LiteralPath "$fixture\.tools\launcher" -Filter '*.log').Count -eq 2) 'Backend logs missing.'
        Write-Host 'PASS: cold start, readiness wait, logging, check mode, spaces and unrelated working directory'

        & $powershell -NoProfile -ExecutionPolicy RemoteSigned -File "$fixture\scripts\start-booth.ps1" -Check
        Assert-True ($LASTEXITCODE -eq 0) 'Reuse failed.'
        Assert-True ((Get-Content -LiteralPath "$fixture\server-starts.txt").Count -eq 1) 'Reuse started a duplicate backend.'
        Write-Host 'PASS: reuse of background server after launcher exits'

        $guard = [System.Threading.Mutex]::new($false, 'Local\PhotoBoothStartup')
        $locked = $guard.WaitOne(0)
        try {
            Assert-True $locked 'Another launcher is active; cannot test duplicate-click guard.'
            $callsBefore = @(Get-Content -LiteralPath "$fixture\kiosk-calls.txt").Count
            & $powershell -NoProfile -ExecutionPolicy RemoteSigned -File "$fixture\scripts\start-booth.ps1" -Check
            Assert-True ($LASTEXITCODE -eq 0) 'Repeated launch did not exit cleanly.'
            Assert-True (@(Get-Content -LiteralPath "$fixture\kiosk-calls.txt").Count -eq $callsBefore) 'Repeated launch opened another kiosk.'
        } finally {
            if ($locked) { $guard.ReleaseMutex() }
            $guard.Dispose()
        }
        Write-Host 'PASS: repeated-click guard'

        Set-Content -LiteralPath "$fixture\scripts\start-home-kiosk.cmd" -Value "@exit /b 7"
        Assert-True ((Invoke-FixtureFailure 'kiosk-failure') -ne 0) 'Kiosk failure was hidden.'
        Assert-True ((Invoke-RestMethod -Uri "http://127.0.0.1:$port/api/health/ready").status -eq 'ready') 'Kiosk failure stopped backend.'
        Write-Host 'PASS: kiosk failure reported; backend stays running'

        Stop-FixtureServer
        Set-Content -LiteralPath "$fixture\scripts\start.ps1" -Value "throw 'fixture startup failure'"
        Assert-True ((Invoke-FixtureFailure 'startup-failure') -ne 0) 'Backend startup failure was hidden.'
        Assert-True ((Get-Content -LiteralPath "$fixture\startup-failure.txt" -Raw).Contains('server stopped during startup')) 'Missing backend startup diagnostic.'
        Write-Host 'PASS: backend early exit reported'

        Set-Content -LiteralPath "$fixture\scripts\start.ps1" -Value 'Start-Sleep -Seconds 4'
        Assert-True ((Invoke-FixtureFailure 'timeout' 1) -ne 0) 'Readiness timeout was hidden.'
        Assert-True ((Get-Content -LiteralPath "$fixture\timeout.txt" -Raw).Contains('server is not ready')) 'Missing readiness diagnostic.'
        Write-Host 'PASS: bounded readiness timeout'

        & "$fixture\scripts\install-desktop-shortcut.ps1" -DesktopPath "$fixture\Desktop"
        & "$fixture\scripts\install-desktop-shortcut.ps1" -DesktopPath "$fixture\Desktop"
        $shell = New-Object -ComObject WScript.Shell
        $shortcut = $shell.CreateShortcut("$fixture\Desktop\Photo Booth.lnk")
        try {
            Assert-True ($shortcut.TargetPath -eq "$fixture\scripts\start-booth.cmd") 'Shortcut target is incorrect.'
            Assert-True ($shortcut.WorkingDirectory -eq $fixture) 'Shortcut working directory is incorrect.'
            $shortcut.TargetPath = $powershell
            $shortcut.Save()
        } finally {
            $null = [Runtime.InteropServices.Marshal]::FinalReleaseComObject($shortcut)
            $null = [Runtime.InteropServices.Marshal]::FinalReleaseComObject($shell)
        }
        $rejected = $false
        try { & "$fixture\scripts\install-desktop-shortcut.ps1" -DesktopPath "$fixture\Desktop" }
        catch { $rejected = $_.Exception.Message.Contains('different Photo Booth shortcut') }
        Assert-True $rejected 'Installer overwrote an unrelated shortcut.'
        Write-Host 'PASS: shortcut paths, reinstall and name-collision protection'
    } finally { Pop-Location }
} finally { Stop-FixtureServer }
Write-Host "Launcher integration checks passed. Evidence: $fixture"
