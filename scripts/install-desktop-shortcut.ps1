param(
    [string]$DesktopPath = [Environment]::GetFolderPath('DesktopDirectory')
)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$launcher = Join-Path $PSScriptRoot 'start-booth.cmd'
if (-not (Test-Path -LiteralPath $launcher -PathType Leaf)) { throw "Missing launcher: $launcher" }
if (-not (Test-Path -LiteralPath $DesktopPath -PathType Container)) { throw "Desktop folder not found: $DesktopPath" }
$shortcutPath = Join-Path $DesktopPath 'Photo Booth.lnk'
$shell = New-Object -ComObject WScript.Shell
try {
    # Leave an unrelated shortcut with the same name intact.
    $shortcut = $shell.CreateShortcut($shortcutPath)
    if ((Test-Path -LiteralPath $shortcutPath) -and $shortcut.TargetPath -ne $launcher) {
        throw "A different Photo Booth shortcut already exists at $shortcutPath. Rename it before installing this one."
    }
    $shortcut.TargetPath = $launcher
    $shortcut.WorkingDirectory = $projectRoot
    $shortcut.Description = 'Start the Photo Booth server and open customer mode'
    $shortcut.IconLocation = "$env:SystemRoot\System32\shell32.dll,35"
    $shortcut.WindowStyle = 1
    $shortcut.Save()
    Write-Host "Created: $shortcutPath"
    $stopLauncher = Join-Path $PSScriptRoot 'stop-booth.cmd'
    if (-not (Test-Path -LiteralPath $stopLauncher)) { throw "Missing launcher: $stopLauncher" }
    $stopPath = Join-Path $DesktopPath 'Stop Photo Booth.lnk'
    $stopShortcut = $shell.CreateShortcut($stopPath)
    try {
        if ((Test-Path -LiteralPath $stopPath) -and $stopShortcut.TargetPath -ne $stopLauncher) {
            throw "A different Stop Photo Booth shortcut already exists at $stopPath. Rename it before installing this one."
        }
        $stopShortcut.TargetPath = $stopLauncher
        $stopShortcut.WorkingDirectory = $projectRoot
        $stopShortcut.Description = 'Stop this Photo Booth server after returning to Windows'
        $stopShortcut.IconLocation = "$env:SystemRoot\System32\shell32.dll,131"
        $stopShortcut.WindowStyle = 7
        $stopShortcut.Save()
        Write-Host "Created: $stopPath"
    } finally {
        $null = [Runtime.InteropServices.Marshal]::FinalReleaseComObject($stopShortcut)
    }
} finally {
    if ($null -ne $shortcut) { $null = [Runtime.InteropServices.Marshal]::FinalReleaseComObject($shortcut) }
    $null = [Runtime.InteropServices.Marshal]::FinalReleaseComObject($shell)
}
