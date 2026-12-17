$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$expectedPython = Join-Path $projectRoot '.venv\Scripts\python.exe'

function Test-BoothServerProcess($Process) {
    $command = $Process.CommandLine
    if (-not $command -or $command -notmatch '\s-m\s+uvicorn\s+app\.main:create_app(?:\s|$)' -or
        $command -notmatch '--port\s+8000(?:\s|$)') { return $false }
    # Windows venv python.exe can delegate to the base interpreter. The listening
    # child then has the base Python path; verify its live project-owned ancestry.
    $candidate = $Process
    for ($depth = 0; $depth -lt 8 -and $null -ne $candidate; $depth++) {
        if ($candidate.CommandLine -and $candidate.CommandLine.IndexOf($expectedPython, [StringComparison]::OrdinalIgnoreCase) -ge 0) {
            return $true
        }
        if (-not $candidate.ParentProcessId) { break }
        $parent = Get-CimInstance Win32_Process -Filter "ProcessId=$($candidate.ParentProcessId)"
        if ($null -eq $parent -or $parent.CreationDate -gt $candidate.CreationDate) { break }
        $candidate = $parent
    }
    return $false
}

Add-Type -AssemblyName System.Windows.Forms
$guard = [Threading.Mutex]::new($false, 'Local\PhotoBoothStartup')
$ownsLock = $false
try {
    try { $ownsLock = $guard.WaitOne(0) }
    catch [Threading.AbandonedMutexException] { $ownsLock = $true }
    if (-not $ownsLock) { throw 'Return to Windows from customer mode and wait for startup to finish before stopping Photo Booth.' }
    $listeners = @(Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue)
    if (-not $listeners.Count) {
        [Windows.Forms.MessageBox]::Show('Photo Booth is already stopped.', 'Stop Photo Booth') | Out-Null
        return
    }
    $servers = @($listeners | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object {
        Get-CimInstance Win32_Process -Filter "ProcessId=$_"
    })
    if (@($servers | Where-Object { -not (Test-BoothServerProcess $_) }).Count -or -not $servers.Count) {
        throw 'Port 8000 belongs to a different or unrecognized application. Nothing was stopped.'
    }
    $answer = [Windows.Forms.MessageBox]::Show(
        'Stop the Photo Booth server? Finish any customer sessions, generation, uploads and printing first.',
        'Stop Photo Booth', [Windows.Forms.MessageBoxButtons]::YesNo, [Windows.Forms.MessageBoxIcon]::Question)
    if ($answer -ne [Windows.Forms.DialogResult]::Yes) { return }
    foreach ($server in $servers) {
        $current = Get-CimInstance Win32_Process -Filter "ProcessId=$($server.ProcessId)"
        if ($null -ne $current) {
            if ($current.CreationDate -ne $server.CreationDate -or -not (Test-BoothServerProcess $current)) {
                throw 'The server process changed. Nothing further was stopped; try again.'
            }
            Stop-Process -Id $current.ProcessId -ErrorAction Stop
        }
    }
    $timer = [Diagnostics.Stopwatch]::StartNew()
    while (@(Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue).Count) {
        if ($timer.Elapsed.TotalSeconds -ge 10) { throw 'Port 8000 is still listening. The server did not stop completely.' }
        Start-Sleep -Milliseconds 200
    }
    [Windows.Forms.MessageBox]::Show('Photo Booth server stopped. Use Photo Booth to start it again.', 'Stop Photo Booth') | Out-Null
} catch {
    [Windows.Forms.MessageBox]::Show($_.Exception.Message, 'Stop Photo Booth', 'OK', 'Error') | Out-Null
    exit 1
} finally {
    if ($ownsLock) { $guard.ReleaseMutex() }
    $guard.Dispose()
}
