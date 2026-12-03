#requires -Version 5.1
[CmdletBinding(SupportsShouldProcess = $true, ConfirmImpact = 'High')]
param()

$ErrorActionPreference = 'Stop'
if (-not [Environment]::Is64BitProcess -or -not [Security.Principal.WindowsIdentity]::GetCurrent().IsSystem) {
    throw 'Use 64-bit Windows PowerShell as LocalSystem from the separate Windows maintenance account.'
}
$backupRoot = Join-Path $env:ProgramData 'PhotoBoothKiosk'
$backupFile = Join-Path $backupRoot 'edge-before.json'
$expectedFile = Join-Path $backupRoot 'assigned-access.xml'
if (-not (Test-Path -LiteralPath $backupFile) -or -not (Test-Path -LiteralPath $expectedFile)) {
    throw 'Protected kiosk backup not found. Recover through the original MDM/provisioning authority.'
}
$snapshot = Get-Content -LiteralPath $backupFile -Raw | ConvertFrom-Json
function Restore-RegistryValue($key, $name, $value, $kind) {
    # JSON does not preserve CLR array/numeric types required by RegistryKey.SetValue.
    $typed = switch ($kind) {
        'DWord' { [int]$value; break }
        'QWord' { [long]$value; break }
        'MultiString' { ,([string[]]$value); break }
        'Binary' { ,([byte[]]$value); break }
        'None' { ,([byte[]]$value); break }
        default { [string]$value }
    }
    $key.SetValue($name, $typed, $kind)
}
$assigned = Get-CimInstance -Namespace 'root\cimv2\mdm\dmmap' -ClassName MDM_AssignedAccess
if ($assigned.Configuration) {
    [xml]$current = [System.Net.WebUtility]::HtmlDecode($assigned.Configuration)
    [xml]$expected = Get-Content -LiteralPath $expectedFile -Raw
    if ($current.OuterXml -ne $expected.OuterXml) { throw 'Assigned Access changed since installation. Use its current management authority.' }
}
if (-not $PSCmdlet.ShouldProcess($env:COMPUTERNAME, 'Remove this Assigned Access deployment and restore saved Edge policy values')) { return }
$assigned.Configuration = $null
Set-CimInstance -CimInstance $assigned | Out-Null
$edge = [Microsoft.Win32.Registry]::LocalMachine.CreateSubKey('SOFTWARE\Policies\Microsoft\Edge')
try {
    foreach ($item in $snapshot) {
        if ($item.group -eq 'list') {
            $edge.DeleteSubKeyTree($item.name, $false)
            if ($item.present) {
                $key = $edge.CreateSubKey($item.name)
                try {
                    foreach ($value in $item.values) { Restore-RegistryValue $key $value.name $value.value $value.kind }
                } finally { $key.Close() }
            }
        } elseif ($item.present) {
            Restore-RegistryValue $edge $item.name $item.value $item.kind
        } else { $edge.DeleteValue($item.name, $false) }
    }
} finally { $edge.Close() }
Write-Output 'Kiosk deployment removed; previous Edge policy values restored. Reboot. Keep the protected backup for audit.'
