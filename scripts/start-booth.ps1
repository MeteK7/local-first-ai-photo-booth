param(
    [switch]$Check,
    [ValidateRange(1, 300)][int]$StartupTimeoutSeconds = 60
)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$serverScript = Join-Path $PSScriptRoot 'start.ps1'
$kioskScript = Join-Path $PSScriptRoot 'start-home-kiosk.cmd'
$logDirectory = Join-Path $projectRoot '.tools\launcher'
$backend = $null
$ownsLock = $false
$guard = [System.Threading.Mutex]::new($false, 'Local\PhotoBoothStartup')

function Test-BoothReady {
    try {
        $health = Invoke-RestMethod -Uri 'http://127.0.0.1:8000/api/health/ready' -TimeoutSec 2
        return $health.status -eq 'ready' -and $health.database -eq 'ready' -and $health.storage -eq 'ready'
    } catch { return $false }
}

function Test-BoothPort {
    $client = [System.Net.Sockets.TcpClient]::new()
    try {
        $pending = $client.BeginConnect('127.0.0.1', 8000, $null, $null)
        try {
            if (-not $pending.AsyncWaitHandle.WaitOne(1000)) { return $false }
            $client.EndConnect($pending)
            return $true
        } finally { $pending.AsyncWaitHandle.Close() }
    } catch { return $false }
    finally { $client.Close() }
}

try {
    try { $ownsLock = $guard.WaitOne(0) }
    catch [System.Threading.AbandonedMutexException] { $ownsLock = $true }
    if (-not $ownsLock) {
        Write-Host 'Photo Booth is already starting or customer mode is open.'
        return
    }

    Write-Host 'Starting Photo Booth...'
    if (-not (Test-BoothReady)) {
        if (-not (Test-BoothPort)) {
            foreach ($required in @('start.ps1', 'start-home-kiosk.cmd', '..\.venv\Scripts\python.exe', '..\frontend\dist\photo-booth\browser\index.html')) {
                if (-not (Test-Path -LiteralPath (Join-Path $PSScriptRoot $required) -PathType Leaf)) {
                    throw "The booth installation is incomplete (missing $required). Follow README.md to finish setup."
                }
            }
            $null = New-Item -ItemType Directory -Path $logDirectory -Force
            $runId = Get-Date -Format 'yyyyMMdd-HHmmss-fff'
            $stdout = Join-Path $logDirectory "backend-$runId.log"
            $stderr = Join-Path $logDirectory "backend-$runId.error.log"
            $powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
            $backend = Start-Process -FilePath $powershell -ArgumentList @(
                '-NoProfile', '-ExecutionPolicy', 'RemoteSigned', '-File', ('"{0}"' -f $serverScript)
            ) -WorkingDirectory $projectRoot -WindowStyle Hidden -RedirectStandardOutput $stdout -RedirectStandardError $stderr -PassThru
            Write-Host "Starting the server. Logs: $logDirectory"
        } else {
            Write-Host 'Waiting for the existing server on port 8000...'
        }

        $timer = [System.Diagnostics.Stopwatch]::StartNew()
        while (-not (Test-BoothReady)) {
            if ($null -ne $backend -and $backend.HasExited) {
                throw "The server stopped during startup. Check $stderr"
            }
            if ($timer.Elapsed.TotalSeconds -ge $StartupTimeoutSeconds) {
                throw "The server is not ready. Check that PostgreSQL is running and setup is complete. Check $logDirectory for startup logs. If another app uses port 8000, close that app first."
            }
            Start-Sleep -Milliseconds 500
        }
    }

    Write-Host 'Server ready. Opening customer mode...'
    if ($Check) { & $kioskScript --check }
    else { & $kioskScript }
    if ($LASTEXITCODE -ne 0) { throw 'Customer mode could not start. Check the messages above.' }
} finally {
    # Returning to Windows or a kiosk failure must not stop an existing server or its jobs.
    if ($null -ne $backend) { $backend.Dispose() }
    if ($ownsLock) { $guard.ReleaseMutex() }
    $guard.Dispose()
}
