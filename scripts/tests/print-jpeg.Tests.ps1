param(
    [string]$Printer = 'EPSON L3350 Series',
    [string]$OutputDirectory = (Join-Path $PSScriptRoot '../../.tools/print-4r-check')
)

# Uses the installed printer and production XPS renderer. No job is spooled.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing,WindowsBase,PresentationCore
. (Join-Path $PSScriptRoot '../print-driver.ps1')
$adapter = Join-Path $PSScriptRoot '../print-jpeg.ps1'
$run = Join-Path $OutputDirectory ([guid]::NewGuid().ToString('N'))
$null = New-Item -ItemType Directory -Force -Path $run

function Assert-Near($actual, $expected, [string]$label) {
    if ($null -eq $actual -or [Math]::Abs([double]$actual - $expected) -gt 0.02) {
        throw "$label expected $expected, got $actual"
    }
}

function Invoke-Adapter([string]$action, $selection, [hashtable]$extra = @{}) {
    $encoded = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes(($selection | ConvertTo-Json -Compress)))
    $reply = & $adapter -Action $action -Printer $Printer -ConfigBase64 $encoded @extra | ConvertFrom-Json
    if ($reply.state -ne 'ready') { throw "$action failed: $($reply.detail)" }
    return $reply
}

function Assert-Xps($path, $report) {
    $package = [IO.Packaging.Package]::Open($path, [IO.FileMode]::Open, [IO.FileAccess]::Read)
    try {
        $parts = @($package.GetParts())
        $pageFile = $parts | Where-Object { $_.Uri.OriginalString -like '*.fpage' }
        if (@($pageFile).Count -ne 1) { throw 'Expected one fixed page.' }
        $page = Read-PrintXml ($pageFile.GetStream())
        Assert-Near $page.DocumentElement.Width $report.width 'XPS page width'
        Assert-Near $page.DocumentElement.Height $report.height 'XPS page height'
        $resource = $parts | Where-Object ContentType -Like 'image/*' | Select-Object -First 1
        if (-not $resource) { throw 'No bitmap resource in XPS.' }
        $imageStream = $resource.GetStream()
        $buffer = [IO.MemoryStream]::new()
        try {
            $imageStream.CopyTo($buffer)
            $buffer.Position = 0
            $bitmap = [Windows.Media.Imaging.BitmapFrame]::Create(
                $buffer, [Windows.Media.Imaging.BitmapCreateOptions]::PreservePixelFormat,
                [Windows.Media.Imaging.BitmapCacheOption]::OnLoad)
            Assert-Near $bitmap.PixelWidth $report.pixel_width 'Embedded bitmap width'
            Assert-Near $bitmap.PixelHeight $report.pixel_height 'Embedded bitmap height'
        } finally { $imageStream.Dispose(); $buffer.Dispose() }
        $ticketModes = foreach ($entry in ($parts | Where-Object ContentType -Like '*printticket+xml')) {
            $xml = Read-PrintXml ($entry.GetStream())
            Get-PrintOptions $xml 'PageBorderless' | ForEach-Object { (Get-PrintId $_).Split('}')[-1] }
        }
        $mode = if ($report.borderless) { 'Borderless' } else { 'None' }
        if ($mode -notin $ticketModes) { throw "XPS did not contain the $mode ticket." }
    } finally { $package.Close() }
}

$mock = @{ width = 384; height = 576; area = [Windows.Rect]::new(8, 10, 358, 528) }
$rect = Get-PhotoRectangle $mock @{ mode = 'bordered' } 'Photo' 1200 1800
Assert-Near $rect.Y ($mock.height - $rect.Bottom) 'Asymmetric-driver top and bottom margins'
Assert-Near $rect.X ($mock.width - $rect.Right) 'Asymmetric-driver left and right margins'
if (-not $mock.area.Contains($rect)) { throw 'Image crosses a hardware margin.' }

$bordered = @{ mode = 'bordered'; crop_x = 'center'; crop_y = 'center' }
$media = (Invoke-Adapter Capabilities $bordered).media | Where-Object id -Like '*}PhotographicHighGloss' | Select-Object -First 1
if (-not $media) { throw 'Expected the Epson Premium Glossy media option.' }
$bordered.media = $media.id
$options = Invoke-Adapter Capabilities $bordered
if (-not $options.borderless) { throw 'Driver does not advertise borderless on Premium Glossy.' }
$bordered.quality = ($options.quality | Where-Object id -Like '*}Standard' | Select-Object -First 1).id
$borderless = $bordered.Clone()
$borderless.mode = 'borderless'
$borderless.quality = ($options.quality | Where-Object id -Like '*}HighQuality' | Select-Object -First 1).id
$borderless.crop_x = 'end'

foreach ($selection in $bordered, $borderless) {
    $detail = if ($selection.mode -eq 'borderless') { '*}HighQuality' } else { '*}Quality' }
    $selection.resolution = ((Invoke-Adapter Capabilities $selection).resolution |
        Where-Object id -Like $detail | Select-Object -First 1).id
    if (-not $selection.quality -or -not $selection.resolution) { throw 'Driver quality or resolution was missing.' }
    $null = Invoke-Adapter Validate $selection
}
$cases = @(
    @{ name = 'bordered-nikon'; config = $bordered; width = 4000; height = 6000; orientation = 'Portrait'; layout = 'Photo' },
    @{ name = 'bordered-ai'; config = $bordered; width = 1800; height = 1200; orientation = 'Landscape'; layout = 'Photo' },
    @{ name = 'bordered-strip'; config = $borderless; width = 1800; height = 600; orientation = 'Landscape'; layout = 'HorizontalStrip' },
    @{ name = 'borderless-nikon'; config = $borderless; width = 6000; height = 4000; orientation = 'Landscape'; layout = 'Photo' },
    @{ name = 'borderless-wide'; config = $borderless; width = 1280; height = 720; orientation = 'Landscape'; layout = 'Photo' },
    @{ name = 'five-copies'; config = $bordered; width = 1800; height = 1200; orientation = 'Landscape'; layout = 'Photo'; copies = 5 }
)
foreach ($case in $cases) {
    $source = Join-Path $run "$($case.name).jpg"
    $xps = Join-Path $run "$($case.name).xps"
    $bitmap = [Drawing.Bitmap]::new($case.width, $case.height)
    try { $bitmap.Save($source, [Drawing.Imaging.ImageFormat]::Jpeg) } finally { $bitmap.Dispose() }
    $copies = if ($case.copies) { $case.copies } else { 1 }
    $report = Invoke-Adapter Preview $case.config @{ ImagePath = $source; PreviewPath = $xps; Layout = $case.layout; Copies = $copies }
    Assert-Near $report.copies $copies 'GDI copy count'
    $expectBorderless = $case.layout -eq 'Photo' -and $case.config.mode -eq 'borderless'
    if ($report.orientation -ne $case.orientation -or $report.borderless -ne $expectBorderless -or
        $report.quality -ne $case.config.quality -or $report.resolution -ne $case.config.resolution) {
        throw "The driver changed a setting for $($case.name)."
    }
    Assert-Near $report.pixel_width $case.width 'Image pixel width'
    Assert-Near $report.pixel_height $case.height 'Image pixel height'
    Assert-Near ($report.image_width / $report.image_height) ($case.width / $case.height) 'Aspect ratio'
    Assert-Near ([Math]::Min($report.width, $report.height)) 384 '4R short side'
    Assert-Near ([Math]::Max($report.width, $report.height)) 576 '4R long side'
    if ($report.borderless) {
        Assert-Near ($report.x + $report.image_width) $report.width 'Borderless right edge'
        if ($report.x -gt 0.02 -or $report.y -gt 0.02 -or $report.y + $report.image_height -lt $report.height - 0.02) {
            throw 'The image does not cover the whole sheet.'
        }
    } else {
        Assert-Near $report.x ($report.width - $report.x - $report.image_width) 'Left and right margins'
        Assert-Near $report.y ($report.height - $report.y - $report.image_height) 'Top and bottom margins'
    }
    Assert-Xps $xps $report
    "$($case.name): $($report | ConvertTo-Json -Compress)"
}
"Driver and XPS checks passed. Previews: $run"
