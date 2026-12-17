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
