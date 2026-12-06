$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$tools = Join-Path $root '.tools'
$output = Join-Path $tools 'home-kiosk'
$archive = Join-Path $tools 'webview2.nupkg'
$sdk = Join-Path $tools 'wv-sdk'
New-Item -ItemType Directory -Path $output -Force | Out-Null
if (!(Test-Path -LiteralPath $archive)) {
    Invoke-WebRequest -UseBasicParsing -Uri 'https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.3537.50/microsoft.web.webview2.1.0.3537.50.nupkg' -OutFile $archive
}
if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne '5EA526BBD728ADDA0DA4D31219267E96460494A427E4894C4E09D9F320F4B9AA') {
    throw 'Unexpected WebView2 package checksum. Check .tools\webview2.nupkg.'
}
New-Item -ItemType Directory -Path $sdk -Force | Out-Null
tar.exe -xf $archive -C $sdk
if ($LASTEXITCODE) { throw 'Could not extract the WebView2 SDK.' }
$core = 'Microsoft.Web.WebView2.Core.dll'
$forms = 'Microsoft.Web.WebView2.WinForms.dll'
Copy-Item -LiteralPath "$sdk\lib\net462\$core","$sdk\lib\net462\$forms","$sdk\runtimes\win-x64\native\WebView2Loader.dll" -Destination $output -Force
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:exe /platform:x64 /optimize+ "/out:$output\Booth.exe" "/reference:$output\$core" "/reference:$output\$forms" /reference:System.Net.Http.dll /reference:System.Web.Extensions.dll "$PSScriptRoot\HomeKiosk.cs"
if ($LASTEXITCODE) { throw 'Kiosk build failed.' }
