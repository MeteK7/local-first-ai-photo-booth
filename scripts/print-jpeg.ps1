param(
    [Parameter(Mandatory)][ValidateSet('Submit','Status','Capabilities','Validate','Configure','Preview')][string]$Action,
    [Parameter(Mandatory)][string]$Printer,
    [string]$Document,
    [ValidateSet('Photo','Filmstrip','HorizontalStrip')][string]$Layout = 'Photo',
    [string]$ImagePath,
    [ValidateRange(1,10)][int]$Copies = 1,
    [string]$ConfigBase64,
    [string]$DriverProfileDirectory,
    [string]$PreviewPath,
    [ValidateSet('bordered','borderless')][string]$Mode = 'bordered'
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)

function Write-Result([string]$State, [string]$Detail) {
    @{state = $State; detail = $Detail} | ConvertTo-Json -Compress
}

function Write-SpoolStatus {
    $job = Get-CimInstance Win32_PrintJob | Where-Object {
        $_.Document -eq $Document -and $_.Name -like "$([WildcardPattern]::Escape($Printer)),*"
    } | Select-Object -First 1
    if (-not $job) {
        Write-Result 'sent' 'Sent to the printer. Check the output tray.'
    } elseif ($job.StatusMask -band 0x104) {
        Write-Result 'unknown' 'Windows removed the job. Check the output tray or ask the booth operator.'
    } elseif ($job.StatusMask -band 0x80) {
        Write-Result 'sent' 'Sent to the printer. Check the output tray.'
    } elseif ($job.StatusMask -band 0x20) {
        Write-Result 'submitted' 'The printer is offline. Windows is holding this print job.'
    } elseif ($job.StatusMask -band 0x40) {
        Write-Result 'submitted' 'The printer needs paper. Windows is holding this print job.'
    } elseif ($job.StatusMask -band 0x607) {
        Write-Result 'submitted' 'The printer needs attention. Ask the booth operator to check the queue.'
    } elseif ($job.StatusMask -band 0x10) {
        Write-Result 'submitted' 'Printing in Windows...'
    } else {
        Write-Result 'submitted' 'Queued in Windows.'
    }
}

if ($Action -eq 'Status') {
    Write-SpoolStatus
    return
}

$submitting = $false
$server = $null
$queue = $null
$gdiDocument = $null
$gdiImage = $null
try {
    Add-Type -AssemblyName System.Printing,ReachFramework,PresentationFramework,PresentationCore,WindowsBase
    . (Join-Path $PSScriptRoot 'print-driver.ps1')
    $defaults = '{"mode":"bordered","crop_x":"center","crop_y":"center"}'
    $config = if ($ConfigBase64) {
        [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($ConfigBase64)) | ConvertFrom-Json
    } else { $defaults | ConvertFrom-Json }
    if ($Action -eq 'Configure' -and -not $ConfigBase64) { $config.mode = $Mode }
    if ($config.mode -notin @('bordered', 'borderless') -or
        $config.crop_x -notin @('start', 'center', 'end') -or $config.crop_y -notin @('start', 'center', 'end')) {
        throw 'Invalid photo print settings.'
    }
    $server = [System.Printing.LocalPrintServer]::new()
    $queue = $server.GetPrintQueue($Printer)

    if ($Action -eq 'Capabilities') {
        $job = Resolve-PrintJob $queue $config 'Portrait' $DriverProfileDirectory
        $capabilities = Read-PrintXml ($queue.GetPrintCapabilitiesAsXml($job.ticket))
        $borderless = $job.ticket.PageBorderless -eq 'Borderless' -or [bool](
            Get-PrintOptions $capabilities 'PageBorderless' | Where-Object { (Get-PrintId $_) -match '\}Borderless$' })
        @{
            state = 'ready'; driver = $queue.QueueDriver.Name; borderless = $borderless
            media = @(Get-PrintChoices $capabilities 'PageMediaType')
            quality = @(Get-PrintChoices $capabilities 'PageOutputQuality')
            resolution = @(Get-PrintChoices $capabilities 'PageResolution')
            paper = "$([Math]::Round($job.width * 25.4 / 96, 1)) x $([Math]::Round($job.height * 25.4 / 96, 1)) mm"
            native_profile = $job.native_profile
        } | ConvertTo-Json -Compress -Depth 5
        return
    }

    if ($Action -eq 'Validate' -or $Action -eq 'Configure') {
        $job = Resolve-PrintJob $queue $config 'Portrait' $DriverProfileDirectory
        if ($Action -eq 'Validate') {
            $null = Resolve-PrintJob $queue $config 'Landscape' $DriverProfileDirectory
            Write-Result 'ready' 'The driver accepted this configuration.'
            return
        }
        # Operator-only desktop command. The Windows dialog returns a private ticket without printing.
        if (-not $DriverProfileDirectory) { throw 'Specify the booth data directory for the driver profile.' }
        $dialog = [Windows.Controls.PrintDialog]::new()
        $dialog.PrintQueue = $queue
        $dialog.PrintTicket = $job.ticket
        if (-not $dialog.ShowDialog()) { Write-Result 'canceled' 'Driver preferences were canceled.'; return }
        $ticket = $dialog.PrintTicket
        if ($dialog.PrintQueue.FullName -ne $queue.FullName -or
            ($ticket.PageBorderless -eq 'Borderless') -ne ($config.mode -eq 'borderless') -or
            -not (Test-FourBySix ($ticket.PageMediaSize.Width * 25400 / 96) ($ticket.PageMediaSize.Height * 25400 / 96))) {
            throw 'Keep the selected printer, 4 x 6 in paper and requested print mode in the Windows dialog.'
        }
        $native = @{
            printer = $queue.FullName; driver = $queue.QueueDriver.Name
            ticket = (Read-PrintXml ($ticket.GetXmlStream())).OuterXml
        } | ConvertTo-Json -Compress
        $null = [IO.Directory]::CreateDirectory($DriverProfileDirectory)
        $profilePath = Join-Path $DriverProfileDirectory "printer-driver-$($config.mode).json"
        $temp = Join-Path $DriverProfileDirectory "$([guid]::NewGuid()).partial"
        try {
            [IO.File]::WriteAllText($temp, $native, [Text.UTF8Encoding]::new($false))
            if ([IO.File]::Exists($profilePath)) { [IO.File]::Replace($temp, $profilePath, [NullString]::Value) }
            else { [IO.File]::Move($temp, $profilePath) }
        } finally { [IO.File]::Delete($temp) }
        Write-Result 'ready' 'The native driver preferences were saved.'
        return
    }

    if ($Action -eq 'Submit') {
        $queue.Refresh()
        if ($queue.IsOffline -or $queue.IsNotAvailable) {
            Write-Result 'failed' 'The printer is offline. Check its power and connection, then try again.'
            return
        }
        if ($queue.IsOutOfPaper) {
            Write-Result 'failed' 'The printer needs paper. Load paper, then try again.'
            return
        }
        if ($queue.IsInError -or $queue.IsPaperJammed -or $queue.IsDoorOpened -or $queue.IsUserInterventionRequired) {
            Write-Result 'failed' 'The printer needs attention. Ask the booth operator to check the queue.'
            return
        }
    }
    # Existing cut strips are printed at their intended physical size on bordered stock.
    if ($Layout -ne 'Photo') { $config.mode = 'bordered' }
    $imageStream = [IO.File]::OpenRead($ImagePath)
    try {
        $frame = [Windows.Media.Imaging.BitmapFrame]::Create(
            $imageStream, [Windows.Media.Imaging.BitmapCreateOptions]::PreservePixelFormat,
            [Windows.Media.Imaging.BitmapCacheOption]::OnLoad)
    } finally { $imageStream.Dispose() }
    $exif = if ($frame.Metadata) { $frame.Metadata.GetQuery('/app1/ifd/{ushort=274}') }
    $matrix = switch ($exif) {
        2 { [Windows.Media.Matrix]::new(-1, 0, 0, 1, 0, 0) }
        3 { [Windows.Media.Matrix]::new(-1, 0, 0, -1, 0, 0) }
        4 { [Windows.Media.Matrix]::new(1, 0, 0, -1, 0, 0) }
        5 { [Windows.Media.Matrix]::new(0, 1, 1, 0, 0, 0) }
        6 { [Windows.Media.Matrix]::new(0, 1, -1, 0, 0, 0) }
        7 { [Windows.Media.Matrix]::new(0, -1, -1, 0, 0, 0) }
        8 { [Windows.Media.Matrix]::new(0, -1, 1, 0, 0, 0) }
    }
    $bitmap = if ($matrix) {
        [Windows.Media.Imaging.TransformedBitmap]::new($frame, [Windows.Media.MatrixTransform]::new($matrix))
    } else { $frame }
    $orientation = if ($Layout -eq 'HorizontalStrip' -or ($Layout -eq 'Photo' -and $bitmap.PixelWidth -gt $bitmap.PixelHeight)) {
        'Landscape'
    } else { 'Portrait' }
    $job = Resolve-PrintJob $queue $config $orientation $DriverProfileDirectory $Copies
    $rect = Get-PhotoRectangle $job $config $Layout $bitmap.PixelWidth $bitmap.PixelHeight
    . (Join-Path $PSScriptRoot 'print-gdi.ps1')
    $gdiImage = [Drawing.Image]::FromFile($ImagePath)
    $rotations = @{
        2='RotateNoneFlipX'; 3='Rotate180FlipNone'; 4='Rotate180FlipX'
        5='Rotate90FlipX'; 6='Rotate90FlipNone'; 7='Rotate270FlipX'; 8='Rotate270FlipNone'
    }
    if ($exif -and $rotations.ContainsKey([int]$exif)) {
        $gdiImage.RotateFlip([Drawing.RotateFlipType]$rotations[[int]$exif])
    }
    $gdiDocument = New-BoothPrintDocument $queue $job $rect $gdiImage $Document ($Action -eq 'Preview')
    if ($Action -eq 'Submit') {
        $submitting = $true
        $gdiDocument.Print()
        Write-Result 'submitted' 'Queued in Windows. Waiting for the printer status.'
        return
    }
    $gdiDocument.Print()
    $gdiPages = $gdiDocument.PrintController.GetPreviewPageInfo()
    try {
        if ($gdiPages.Count -ne 1 -or
            [Math]::Abs($gdiPages[0].PhysicalSize.Width - $job.width * 100 / 96) -gt 2 -or
            [Math]::Abs($gdiPages[0].PhysicalSize.Height - $job.height * 100 / 96) -gt 2) {
            throw 'The GDI preview did not use the expected 4R paper and orientation.'
        }
    } finally { foreach ($gdiPage in $gdiPages) { $gdiPage.Image.Dispose() } }

    $page = [Windows.Documents.FixedPage]::new()
    $page.Width = $job.width
    $page.Height = $job.height
    $page.Clip = [Windows.Media.RectangleGeometry]::new([Windows.Rect]::new(0, 0, $job.width, $job.height))
    $picture = [Windows.Controls.Image]::new()
    $picture.Source = $bitmap
    # The rectangle uses pixel aspect ratio. Fill prevents source DPI metadata changing that shape.
    $picture.Stretch = [Windows.Media.Stretch]::Fill
    $picture.Width = $rect.Width
    $picture.Height = $rect.Height
    [Windows.Media.RenderOptions]::SetBitmapScalingMode($picture, [Windows.Media.BitmapScalingMode]::HighQuality)
    [Windows.Documents.FixedPage]::SetLeft($picture, $rect.X)
    [Windows.Documents.FixedPage]::SetTop($picture, $rect.Y)
    $null = $page.Children.Add($picture)
    $page.Measure([Windows.Size]::new($job.width, $job.height))
    $page.Arrange([Windows.Rect]::new(0, 0, $job.width, $job.height))
    $page.UpdateLayout()

    if (-not $PreviewPath) { throw 'Specify an XPS file for the preview.' }
    $xps = [Windows.Xps.Packaging.XpsDocument]::new($PreviewPath, [IO.FileAccess]::Write)
    try { [Windows.Xps.Packaging.XpsDocument]::CreateXpsDocumentWriter($xps).Write($page, $job.ticket) }
    finally { $xps.Close() }
    if ($Action -eq 'Preview') {
        @{
            state = 'ready'; borderless = $job.ticket.PageBorderless -eq 'Borderless'; orientation = $orientation
            width = $job.width; height = $job.height; x = $rect.X; y = $rect.Y
            image_width = $rect.Width; image_height = $rect.Height
            pixel_width = $bitmap.PixelWidth; pixel_height = $bitmap.PixelHeight
            copies = $gdiDocument.PrinterSettings.Copies
            quality = Get-SelectedPrintId $job.ticket 'PageOutputQuality'
            resolution = Get-SelectedPrintId $job.ticket 'PageResolution'
        } | ConvertTo-Json -Compress
        return
    }
} catch {
    $cause = $_.Exception.GetBaseException()
    [Console]::Error.WriteLine(("{0} HRESULT 0x{1:X8}" -f $cause.GetType().Name, $cause.HResult))
    if ($submitting) {
        Write-Result 'unknown' 'Check the output tray or ask the booth operator to check the print queue.'
    } else {
        Write-Result 'failed' $(if ($Action -eq 'Submit') {
            'Windows could not prepare the selected print settings. Check Printer Settings.'
        } else { $_.Exception.Message })
    }
} finally {
    if ($gdiDocument) { $gdiDocument.Dispose() }
    if ($gdiImage) { $gdiImage.Dispose() }
    if ($queue) { $queue.Dispose() }
    if ($server) { $server.Dispose() }
}
