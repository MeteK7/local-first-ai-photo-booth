#requires -Version 5.1
[CmdletBinding(SupportsShouldProcess = $true, ConfirmImpact = 'High')]
param()

$ErrorActionPreference = 'Stop'
if (-not [Environment]::Is64BitProcess) { throw 'Use 64-bit Windows PowerShell.' }
if (-not [Security.Principal.WindowsIdentity]::GetCurrent().IsSystem) {
    throw 'Assigned Access CSP installation requires LocalSystem. See docs/deployment/windows-kiosk.md.'
}
$os = Get-CimInstance Win32_OperatingSystem
if ([int]$os.BuildNumber -lt 22000 -or $os.Caption -match 'Home|Server') {
    throw 'This package targets Windows 11 Pro, Enterprise, Education or IoT Enterprise.'
}
$namespace = 'root\cimv2\mdm\dmmap'
$assigned = Get-CimInstance -Namespace $namespace -ClassName MDM_AssignedAccess
if (-not $assigned) { throw 'The Assigned Access CSP is unavailable on this Windows edition.' }
if ($assigned.Configuration -or $assigned.KioskModeApp -or $assigned.ShellLauncher) {
    throw 'An existing kiosk configuration was found. Manage it through its original provisioning authority.'
}
$edgePath = Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe'
if (-not (Test-Path -LiteralPath $edgePath -PathType Leaf)) { throw 'Install machine-wide Microsoft Edge Stable first.' }
$xmlPath = Join-Path $PSScriptRoot 'assigned-access.xml'
[xml]$xml = Get-Content -LiteralPath $xmlPath -Raw
$policies = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'edge-policies.json') -Raw | ConvertFrom-Json
$backupRoot = Join-Path $env:ProgramData 'PhotoBoothKiosk'
if (Test-Path -LiteralPath $backupRoot) { throw 'A kiosk backup directory already exists. Inspect it before reinstalling.' }
if (-not $PSCmdlet.ShouldProcess($env:COMPUTERNAME, 'Install machine-wide Edge policies and Windows Assigned Access')) { return }

# The backend and recovery account must already have been provisioned by an operator.
# No application password, Windows password, or service credential is accepted here.
New-Item -ItemType Directory -Path $backupRoot | Out-Null
$acl = New-Object System.Security.AccessControl.DirectorySecurity
$acl.SetAccessRuleProtection($true, $false)
foreach ($sid in @('S-1-5-18', 'S-1-5-32-544')) {
    $identity = New-Object System.Security.Principal.SecurityIdentifier($sid)
    $rule = New-Object System.Security.AccessControl.FileSystemAccessRule($identity, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')
    $acl.AddAccessRule($rule)
}
Set-Acl -LiteralPath $backupRoot -AclObject $acl
$regPath = 'SOFTWARE\Policies\Microsoft\Edge'
$edge = [Microsoft.Win32.Registry]::LocalMachine.CreateSubKey($regPath)
$snapshot = @()
try {
    foreach ($group in @('dword', 'string', 'list')) {
        foreach ($property in $policies.$group.PSObject.Properties) {
            $name = $property.Name
            if ($group -eq 'list') {
                $key = $edge.OpenSubKey($name)
                $values = @()
                if ($key) {
                    try {
                        foreach ($entry in $key.GetValueNames()) {
                            $values += @{ name = $entry; kind = $key.GetValueKind($entry).ToString(); value = $key.GetValue($entry, $null, 'DoNotExpandEnvironmentNames') }
                        }
                    } finally { $key.Close() }
                }
                $snapshot += @{ name = $name; group = $group; present = ($null -ne $key); values = $values }
            } else {
                $present = $edge.GetValueNames() -contains $name
                $snapshot += @{ name = $name; group = $group; present = $present
                    kind = $(if ($present) { $edge.GetValueKind($name).ToString() } else { $null })
                    value = $edge.GetValue($name, $null, 'DoNotExpandEnvironmentNames') }
            }
        }
    }
    # Save everything required for rollback before the first policy mutation.
    $snapshot | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath (Join-Path $backupRoot 'edge-before.json') -Encoding UTF8
    $xml.OuterXml | Set-Content -LiteralPath (Join-Path $backupRoot 'assigned-access.xml') -Encoding UTF8
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'Restore-Kiosk.ps1') -Destination $backupRoot
    foreach ($group in @('dword', 'string', 'list')) {
        foreach ($property in $policies.$group.PSObject.Properties) {
            if ($group -eq 'list') {
                $edge.DeleteSubKeyTree($property.Name, $false)
                if (@($property.Value).Count -gt 0) {
                    $key = $edge.CreateSubKey($property.Name)
                    try {
                        $index = 1
                        foreach ($value in $property.Value) { $key.SetValue([string]$index, [string]$value, 'String'); $index++ }
                    } finally { $key.Close() }
                }
            } else {
                $kind = if ($group -eq 'dword') { 'DWord' } else { 'String' }
                $edge.SetValue($property.Name, $property.Value, $kind)
            }
        }
    }
    $assigned.Configuration = [System.Net.WebUtility]::HtmlEncode($xml.OuterXml)
    Set-CimInstance -CimInstance $assigned | Out-Null
    Write-Output 'Policies and Assigned Access submitted. Reboot, verify the customer account and complete the acceptance checklist.'
} catch {
    Write-Warning "Installation did not complete. Restrictions may be partially applied. Recovery package: $backupRoot"
    throw
} finally { $edge.Close() }
