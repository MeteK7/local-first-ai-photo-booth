$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$expectedPython = Join-Path $root '.venv\Scripts\python.exe'
$errors = $null
$tokens = $null
$ast = [Management.Automation.Language.Parser]::ParseFile((Join-Path $root 'scripts\stop-booth.ps1'), [ref]$tokens, [ref]$errors)
if ($errors.Count) { throw 'Stop script syntax errors.' }
$function = $ast.Find({param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq 'Test-BoothServerProcess'}, $true)
. ([scriptblock]::Create($function.Extent.Text))
$valid = '"' + $expectedPython + '" -m uvicorn app.main:create_app --factory --host 127.0.0.1 --port 8000 --workers 1'
if (-not (Test-BoothServerProcess ([pscustomobject]@{CommandLine=$valid}))) { throw 'Valid project server rejected.' }
foreach ($invalid in @('', ($valid.Replace($expectedPython, 'C:\Other\python.exe')), ($valid.Replace('app.main:create_app','other:app')), ($valid.Replace('8000','8001')))) {
    if (Test-BoothServerProcess ([pscustomobject]@{CommandLine=$invalid})) { throw 'Unrelated server accepted.' }
}
Write-Host 'PASS: stop script syntax, project identity, unrelated process and port protection'

$now = Get-Date
$script:fixtureParent = [pscustomobject]@{CommandLine=$valid; ParentProcessId=0; CreationDate=$now.AddSeconds(-1)}
function Get-CimInstance { param($ClassName, $Filter) return $script:fixtureParent }
$child = [pscustomobject]@{CommandLine=$valid.Replace($expectedPython,'C:\Python\python.exe'); ParentProcessId=99999; CreationDate=$now}
if (-not (Test-BoothServerProcess $child)) { throw 'Windows delegated venv child rejected.' }
$script:fixtureParent = [pscustomobject]@{CommandLine='C:\Other\python.exe'; ParentProcessId=0; CreationDate=$now.AddSeconds(-1)}
if (Test-BoothServerProcess $child) { throw 'Unrelated ancestry accepted.' }
$script:fixtureParent = [pscustomobject]@{CommandLine=$valid; ParentProcessId=0; CreationDate=$now.AddSeconds(1)}
if (Test-BoothServerProcess $child) { throw 'Reused parent PID accepted.' }
Write-Host 'PASS: delegated venv child, unrelated ancestry and reused parent PID'

# Exercise real Windows venv delegation and shutdown using an isolated app. This
# never imports the production backend, opens the kiosk or requests AI work.
Remove-Item Function:\Get-CimInstance
. (Join-Path $root 'scripts\stop-booth.ps1')
$fixture = Join-Path $root ('.tools\stop-launcher-tests\path with spaces ' + [guid]::NewGuid().ToString('N'))
$null = New-Item -ItemType Directory -Path "$fixture\app" -Force
Set-Content -LiteralPath "$fixture\app\__init__.py" -Value ''
Set-Content -LiteralPath "$fixture\app\main.py" -Value @'
from fastapi import FastAPI
def create_app():
    app = FastAPI()
    @app.get('/ping')
    def ping():
        return {'status': 'fixture'}
    return app
'@
$reservation = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
$reservation.Start()
$port = $reservation.LocalEndpoint.Port
$reservation.Stop()
$server = $null
$listenerSnapshot = $null
function Assert-StopCheck($condition, [string]$message) {
    if (-not $condition) { throw $message }
}
function Assert-StopLockReleased {
    # A separate process is needed: mutex acquisition is recursive on one thread.
    $probe = Join-Path $fixture 'lock-probe.ps1'
    Set-Content -LiteralPath $probe -Value @'
$guard = [Threading.Mutex]::new($false, 'Local\PhotoBoothStartup')
$owns = $guard.WaitOne(0)
if (-not $owns) { exit 9 }
$guard.ReleaseMutex()
$guard.Dispose()
'@
    & "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -File $probe
    Assert-StopCheck ($LASTEXITCODE -eq 0) 'Shutdown retained the start/stop lock.'
}
try {
    $server = Start-Process -FilePath $expectedPython -ArgumentList @(
        '-m', 'uvicorn', 'app.main:create_app', '--factory', '--host', '127.0.0.1', '--port', $port, '--workers', '1'
    ) -WorkingDirectory $fixture -WindowStyle Hidden -RedirectStandardOutput "$fixture\server.log" -RedirectStandardError "$fixture\server.error.log" -PassThru
    $timer = [Diagnostics.Stopwatch]::StartNew()
    while ($true) {
        try {
            if ((Invoke-RestMethod -Uri "http://127.0.0.1:$port/ping" -TimeoutSec 1).status -eq 'fixture') { break }
        } catch { }
        if ($timer.Elapsed.TotalSeconds -gt 20 -or $server.HasExited) { throw "Fixture server could not start. See $fixture" }
        Start-Sleep -Milliseconds 200
    }
    $listenerId = Get-NetTCPConnection -LocalPort $port -State Listen | Select-Object -First 1 -ExpandProperty OwningProcess
    $listenerSnapshot = Get-CimInstance Win32_Process -Filter "ProcessId=$listenerId"
    Assert-StopCheck (Test-BoothServerProcess $listenerSnapshot $port) 'Real venv server was not recognized.'
    Write-Host "PASS: actual Windows venv listener recognized (PID $listenerId)"

    $result = Stop-BoothBackend -Port $port -ConfirmStop { return $false }
    Assert-StopCheck ($result -eq 'cancelled') 'Cancellation result missing.'
    Assert-StopCheck ((Invoke-RestMethod -Uri "http://127.0.0.1:$port/ping").status -eq 'fixture') 'Cancelled stop killed server.'
    Assert-StopLockReleased
    Write-Host 'PASS: cancellation preserves server and releases lock'

    $result = Stop-BoothBackend -Port $port -ConfirmStop { return $true }
    Assert-StopCheck ($result -eq 'stopped') 'Confirmed shutdown did not finish.'
    Assert-StopCheck (-not @(Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue).Count) 'Listener survived confirmed stop.'
    Assert-StopLockReleased
    Assert-StopCheck ((Stop-BoothBackend -Port $port -ConfirmStop { throw 'Unexpected prompt' }) -eq 'already-stopped') 'Already-stopped state failed.'
    Write-Host 'PASS: real server stopped, port released, final notice cannot retain lock'
} finally {
    if ($null -ne $listenerSnapshot) {
        $remaining = Get-CimInstance Win32_Process -Filter "ProcessId=$($listenerSnapshot.ProcessId)"
        if ($remaining -and $remaining.CreationDate -eq $listenerSnapshot.CreationDate) { Stop-Process -Id $remaining.ProcessId -ErrorAction SilentlyContinue }
    }
    if ($null -ne $server) {
        if (-not $server.HasExited) { Stop-Process -Id $server.Id -ErrorAction SilentlyContinue }
        $server.Dispose()
    }
}
Write-Host "Stop integration checks passed. Evidence: $fixture"
