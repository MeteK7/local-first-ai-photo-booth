param(
    [string]$Printer = 'EPSON L3350 Series',
    [string]$OutputDirectory = (Join-Path $PSScriptRoot '../../.tools/print-4r-check'),
    [string]$PrintScript = (Join-Path $PSScriptRoot '../print-jpeg.ps1')
)

# Run the production adapter against the installed driver with a preview
# controller. No job reaches the Windows spooler and no paper is consumed.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$null = New-Item -ItemType Directory -Force -Path $OutputDirectory
$script:testPrinter = $Printer

function Get-CimInstance {
    param([string]$ClassName)
    if ($ClassName -eq 'Win32_Printer') {
        return [pscustomobject]@{ Name = $script:testPrinter; WorkOffline = $false; PrinterStatus = 3 }
    }
    if ($ClassName -ne 'Win32_PrintJob') { throw "Unexpected CIM query: $ClassName" }
}

function New-Object {
    param([string]$TypeName)
    if ($TypeName -eq 'System.Drawing.Printing.StandardPrintController') {
        $script:previewController = [System.Drawing.Printing.PreviewPrintController]::new()
        return $script:previewController
    }
    if ($TypeName -ne 'System.Drawing.Printing.PrintDocument') {
        throw "Unexpected object construction: $TypeName"
    }
    $document = [System.Drawing.Printing.PrintDocument]::new()
    $document.add_PrintPage({
        param($sender, $event)
        $script:observedPage = [pscustomobject]@{
            Width = $event.PageBounds.Width
            Height = $event.PageBounds.Height
            Paper = $event.PageSettings.PaperSize.PaperName
            RawKind = $event.PageSettings.PaperSize.RawKind
            Clip = $event.Graphics.VisibleClipBounds.ToString()
        }
    })
    return $document
}

$cases = @(
    @{ Name = 'landscape'; Layout = 'Photo'; Width = 1800; Height = 1200; PageWidth = 600; PageHeight = 400 },
    @{ Name = 'portrait'; Layout = 'Photo'; Width = 1200; Height = 1800; PageWidth = 400; PageHeight = 600 },
    @{ Name = 'square'; Layout = 'Photo'; Width = 1200; Height = 1200; PageWidth = 400; PageHeight = 600 },
    @{ Name = 'vertical-strip'; Layout = 'Filmstrip'; Width = 600; Height = 1800; PageWidth = 400; PageHeight = 600 },
    @{ Name = 'horizontal-strip'; Layout = 'HorizontalStrip'; Width = 1800; Height = 600; PageWidth = 600; PageHeight = 400 },
    @{ Name = 'wide-camera'; Layout = 'Photo'; Width = 1280; Height = 720; PageWidth = 600; PageHeight = 400 }
)

foreach ($case in $cases) {
    $source = Join-Path $OutputDirectory ($case.Name + '-source.png')
    $bitmap = [System.Drawing.Bitmap]::new($case.Width, $case.Height)
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    try {
        $graphics.Clear([System.Drawing.Color]::White)
        # All four corners must survive fitting, including for camera and strip ratios.
        $corner = [Math]::Min($case.Width, $case.Height) / 5
        $graphics.FillRectangle([System.Drawing.Brushes]::Red, 0, 0, $corner, $corner)
        $graphics.FillRectangle([System.Drawing.Brushes]::Lime, $case.Width - $corner, 0, $corner, $corner)
        $graphics.FillRectangle([System.Drawing.Brushes]::Blue, 0, $case.Height - $corner, $corner, $corner)
        $graphics.FillRectangle([System.Drawing.Brushes]::Magenta, $case.Width - $corner, $case.Height - $corner, $corner, $corner)
        $bitmap.Save($source, [System.Drawing.Imaging.ImageFormat]::Png)
    } finally {
        $graphics.Dispose()
        $bitmap.Dispose()
    }
    $script:observedPage = $null
    $report = (. $PrintScript -Action Submit -Printer $Printer -Document ('4R preview ' + $case.Name) -Layout $case.Layout -ImagePath $source) | ConvertFrom-Json
    if ($report.state -ne 'sent') { throw "Preview failed for $($case.Name): $($report.detail)" }
    if ([Math]::Abs($script:observedPage.Width - $case.PageWidth) -gt 2 -or
        [Math]::Abs($script:observedPage.Height - $case.PageHeight) -gt 2) {
        throw "Wrong page size for $($case.Name): $($script:observedPage | ConvertTo-Json -Compress)"
    }
    $pages = $script:previewController.GetPreviewPageInfo()
    if ($pages.Count -ne 1) { throw "Expected exactly one preview page for $($case.Name)" }
    $preview = [System.Drawing.Bitmap]::new($pages[0].Image, $case.PageWidth, $case.PageHeight)
    try {
        $preview.Save((Join-Path $OutputDirectory ($case.Name + '-preview.png')), [System.Drawing.Imaging.ImageFormat]::Png)
        $colors = @{ Red = 0; Green = 0; Blue = 0; Magenta = 0 }
        for ($y = 0; $y -lt $preview.Height; $y += 3) {
            for ($x = 0; $x -lt $preview.Width; $x += 3) {
                $pixel = $preview.GetPixel($x, $y)
                if ($pixel.R -gt 180 -and $pixel.G -lt 80 -and $pixel.B -lt 80) { $colors.Red++ }
                if ($pixel.G -gt 180 -and $pixel.R -lt 80 -and $pixel.B -lt 80) { $colors.Green++ }
                if ($pixel.B -gt 180 -and $pixel.R -lt 80 -and $pixel.G -lt 80) { $colors.Blue++ }
                if ($pixel.R -gt 180 -and $pixel.B -gt 180 -and $pixel.G -lt 80) { $colors.Magenta++ }
            }
        }
        foreach ($color in $colors.Keys) {
            if ($colors[$color] -lt 20) { throw "Missing $color corner in $($case.Name) preview" }
        }
        [pscustomobject]@{ Case = $case.Name; Page = $script:observedPage; Corners = $colors } | ConvertTo-Json -Compress
    } finally {
        $preview.Dispose()
        $pages[0].Image.Dispose()
    }
}

# A driver without a 4R form must fail before calling Print(), rather than
# silently printing on Letter/A4 again. The PDF driver has no 4R form here.
if ([System.Drawing.Printing.PrinterSettings]::InstalledPrinters -contains 'Microsoft Print to PDF') {
    $script:testPrinter = 'Microsoft Print to PDF'
    $script:observedPage = $null
    $report = (. $PrintScript -Action Submit -Printer $script:testPrinter -Document '4R unsupported paper' -ImagePath $source) | ConvertFrom-Json
    if ($report.state -ne 'failed' -or $report.detail -notlike '*does not offer 10 x 15 cm*' -or $script:observedPage) {
        throw 'A driver without 4R support must fail before printing.'
    }
    'PASS: unsupported paper rejected before printing.'
}
