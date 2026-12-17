$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$expectedPython = Join-Path $projectRoot '.venv\Scripts\python.exe'

function Test-BoothServerProcess($Process, [int]$Port = 8000) {
    $command = $Process.CommandLine
    if (-not $command -or $command -notmatch '\s-m\s+uvicorn\s+app\.main:create_app(?:\s|$)' -or
        $command -notmatch "--port\s+$Port(?:\s|`$)") { return $false }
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

function Show-BoothStopMessage([string]$Text, [switch]$Confirm, [switch]$Failure) {
    Add-Type -AssemblyName System.Windows.Forms
    # An ownerless message box from a hidden PowerShell window can remain behind
    # the operator's apps. Use a visible topmost owner and a taskbar entry.
    $owner = New-Object Windows.Forms.Form
    try {
        $owner.Text = 'Stop Photo Booth'
        $owner.TopMost = $true
        $owner.StartPosition = 'CenterScreen'
        $owner.Size = New-Object Drawing.Size(360, 100)
        $owner.FormBorderStyle = 'FixedDialog'
        $owner.MinimizeBox = $false
        $owner.MaximizeBox = $false
        $owner.Show()
        $owner.Activate()
        if ($Confirm) {
            return [Windows.Forms.MessageBox]::Show($owner, $Text, 'Stop Photo Booth',
                [Windows.Forms.MessageBoxButtons]::YesNo, [Windows.Forms.MessageBoxIcon]::Question,
                [Windows.Forms.MessageBoxDefaultButton]::Button2) -eq [Windows.Forms.DialogResult]::Yes
        }
        $icon = if ($Failure) { [Windows.Forms.MessageBoxIcon]::Error } else { [Windows.Forms.MessageBoxIcon]::Information }
        $null = [Windows.Forms.MessageBox]::Show($owner, $Text, 'Stop Photo Booth', [Windows.Forms.MessageBoxButtons]::OK, $icon)
    } finally { $owner.Dispose() }
}

function Stop-BoothBackend([scriptblock]$ConfirmStop, [int]$Port = 8000) {
    $guard = [Threading.Mutex]::new($false, 'Local\PhotoBoothStartup')
    $ownsLock = $false
    try {
        try { $ownsLock = $guard.WaitOne(0) }
        catch [Threading.AbandonedMutexException] { $ownsLock = $true }
        if (-not $ownsLock) { throw 'Return to Windows from customer mode and wait for startup to finish before stopping Photo Booth.' }
        $listeners = @(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)
        if (-not $listeners.Count) {
            return 'already-stopped'
        }
        $servers = @($listeners | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object {
            Get-CimInstance Win32_Process -Filter "ProcessId=$_"
        })
        if (@($servers | Where-Object { -not (Test-BoothServerProcess $_ $Port) }).Count -or -not $servers.Count) {
            throw "Port $Port belongs to a different or unrecognized application. Nothing was stopped."
        }
        if (-not (& $ConfirmStop)) { return 'cancelled' }
        foreach ($server in $servers) {
            $current = Get-CimInstance Win32_Process -Filter "ProcessId=$($server.ProcessId)"
            if ($null -ne $current) {
                if ($current.CreationDate -ne $server.CreationDate -or -not (Test-BoothServerProcess $current $Port)) {
                    throw 'The server process changed. Nothing further was stopped; try again.'
                }
                Stop-Process -Id $current.ProcessId -ErrorAction Stop
            }
        }
        $timer = [Diagnostics.Stopwatch]::StartNew()
        while (@(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue).Count) {
            if ($timer.Elapsed.TotalSeconds -ge 10) { throw "Port $Port is still listening. The server did not stop completely." }
            Start-Sleep -Milliseconds 200
        }
        return 'stopped'
    } finally {
        if ($ownsLock) { $guard.ReleaseMutex() }
        $guard.Dispose()
    }
}

# Dot-sourcing exposes the shutdown operation for offline and isolated tests.
if ($MyInvocation.InvocationName -eq '.') { return }

$logPath = Join-Path $projectRoot '.tools\launcher\stop-booth.log'
function Write-StopLog([string]$Message) {
    $null = New-Item -ItemType Directory -Path (Split-Path -Parent $logPath) -Force
    Add-Content -LiteralPath $logPath -Value ('{0:o} {1}' -f (Get-Date), $Message)
}
try {
    Write-StopLog 'Checking server.'
    $result = Stop-BoothBackend -ConfirmStop {
        Write-StopLog 'Waiting for operator confirmation.'
        $confirmed = Show-BoothStopMessage -Confirm -Text 'Stop the Photo Booth server? Finish any customer sessions, generation, uploads and printing first.'
        Write-StopLog "Confirmation accepted: $confirmed"
        return $confirmed
    }
    Write-StopLog "Result: $result"
    # Stop-BoothBackend has released the lock before any final notice waits for OK.
    if ($result -eq 'already-stopped') { Show-BoothStopMessage -Text 'Photo Booth is already stopped.' }
    elseif ($result -eq 'stopped') { Show-BoothStopMessage -Text 'Photo Booth server stopped. Use Photo Booth to start it again.' }
} catch {
    $failure = $_.Exception.Message
    try { Write-StopLog "Error: $failure" } catch { }
    Show-BoothStopMessage -Failure -Text $failure
    exit 1
}
