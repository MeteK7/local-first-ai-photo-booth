# The Epson driver exposes private selections in the Windows Print Schema.
function Read-PrintXml($stream) {
    $reader = [IO.StreamReader]::new($stream)
    try { return [xml]$reader.ReadToEnd() } finally { $reader.Dispose() }
}

function Get-PrintId($node, [string]$name = $node.GetAttribute('name')) {
    if ($name -notmatch '^([^:]+):(.+)$') { return $name }
    return "{$($node.GetNamespaceOfPrefix($Matches[1]))}$($Matches[2])"
}

function Get-PrintOptions($xml, [string]$feature) {
    $keyword = 'http://schemas.microsoft.com/windows/2003/08/printing/printschemakeywords'
    foreach ($node in $xml.SelectNodes("/*/*[local-name()='Feature']")) {
        if ((Get-PrintId $node) -ne "{$keyword}$feature") { continue }
        foreach ($option in $node.SelectNodes("./*[local-name()='Option'][@name]")) {
            $constraint = Get-PrintId $option $option.GetAttribute('constrained')
            if (-not $constraint -or $constraint -eq "{$keyword}None") { $option }
        }
    }
}

function Get-PrintValue($node, [string]$property) {
    foreach ($value in $node.SelectNodes("./*[@name]")) {
        if ((Get-PrintId $value) -eq "{http://schemas.microsoft.com/windows/2003/08/printing/printschemakeywords}$property") {
            return $value.InnerText
        }
    }
}

function Get-SelectedPrintId($ticket, [string]$feature) {
    $xml = Read-PrintXml ($ticket.GetXmlStream())
    $option = Get-PrintOptions $xml $feature | Select-Object -First 1
    if ($option) { Get-PrintId $option }
}

function Set-PrintOption($queue, $baseTicket, $option) {
    $delta = Read-PrintXml ([System.Printing.PrintTicket]::new().GetXmlStream())
    $root = $delta.DocumentElement
    $schema = $root.NamespaceURI
    foreach ($attribute in $option.OwnerDocument.DocumentElement.Attributes) {
        if ($attribute.Prefix -eq 'xmlns') { $root.SetAttribute($attribute.Name, $attribute.Value) }
    }
    $feature = $delta.CreateElement('psf', 'Feature', $schema)
    $feature.SetAttribute('name', $option.ParentNode.GetAttribute('name'))
    $choice = $delta.CreateElement('psf', 'Option', $schema)
    $choice.SetAttribute('name', $option.GetAttribute('name'))
    foreach ($property in $option.SelectNodes("./*[local-name()='ScoredProperty']")) {
        $null = $choice.AppendChild($delta.ImportNode($property, $true))
    }
    $null = $feature.AppendChild($choice)
    $null = $root.AppendChild($feature)
    $bytes = [Text.Encoding]::UTF8.GetBytes($delta.OuterXml)
    $stream = [IO.MemoryStream]::new($bytes)
    try {
        $ticket = [System.Printing.PrintTicket]::new($stream)
        return $queue.MergeAndValidatePrintTicket($baseTicket, $ticket).ValidatedPrintTicket
    } finally { $stream.Dispose() }
}

function Test-FourBySix([double]$width, [double]$height) {
    $short = [Math]::Min($width, $height)
    $long = [Math]::Max($width, $height)
    return (([Math]::Abs($short - 101600) -le 500 -and [Math]::Abs($long - 152400) -le 500) -or
            ([Math]::Abs($short - 100000) -le 500 -and [Math]::Abs($long - 150000) -le 500))
}

function Resolve-PrintPaper($queue, $ticket) {
    $size = $ticket.PageMediaSize
    if ($size -and (Test-FourBySix ($size.Width * 25400 / 96) ($size.Height * 25400 / 96))) { return $ticket }
    $caps = Read-PrintXml ($queue.GetPrintCapabilitiesAsXml($ticket))
    $paper = Get-PrintOptions $caps 'PageMediaSize' | Where-Object {
        Test-FourBySix (Get-PrintValue $_ 'MediaSizeWidth') (Get-PrintValue $_ 'MediaSizeHeight')
    } | Sort-Object { (Get-PrintValue $_ 'DisplayName') -match 'Borderless|\btab\b' } | Select-Object -First 1
    if (-not $paper) { throw 'The Windows driver does not offer 10 x 15 cm (4 x 6 in) paper.' }
    return Set-PrintOption $queue $ticket $paper
}

function Resolve-PrintChoice($queue, $ticket, [string]$feature, [string]$id, [string]$description) {
    if (-not $id) { return $ticket }
    $caps = Read-PrintXml ($queue.GetPrintCapabilitiesAsXml($ticket))
    $choice = Get-PrintOptions $caps $feature | Where-Object { (Get-PrintId $_) -eq $id } | Select-Object -First 1
    if (-not $choice) { throw "The selected $description is unavailable for this paper and print mode." }
    return Set-PrintOption $queue $ticket $choice
}

function Get-PrintChoices($xml, [string]$feature) {
    foreach ($option in (Get-PrintOptions $xml $feature)) {
        $id = Get-PrintId $option
        $label = Get-PrintValue $option 'DisplayName'
        if (-not $label) { $label = $id -replace '^\{[^}]*\}', '' }
        $x = Get-PrintValue $option 'ResolutionX'
        $y = Get-PrintValue $option 'ResolutionY'
        if ($x -and $y) { $label = "$label ($x x $y dpi)" }
        [pscustomobject]@{ id = $id; label = $label }
    }
}

function Get-NativePrintProfile($queue, [string]$directory, [string]$mode) {
    if ($directory) {
        $file = Join-Path $directory "printer-driver-$mode.json"
        if (Test-Path -LiteralPath $file -PathType Leaf) {
            $profile = Get-Content -LiteralPath $file -Raw -Encoding UTF8 | ConvertFrom-Json
            if ($profile.printer -eq $queue.FullName -and $profile.driver -eq $queue.QueueDriver.Name) {
                $stream = [IO.MemoryStream]::new([Text.Encoding]::UTF8.GetBytes($profile.ticket))
                try {
                    return [pscustomobject]@{ ticket = [System.Printing.PrintTicket]::new($stream); saved = $true }
                } finally { $stream.Dispose() }
            }
        }
    }
    return [pscustomobject]@{ ticket = $queue.UserPrintTicket; saved = $false }
}

function Resolve-PrintJob($queue, $config, [string]$orientation, [string]$directory, [int]$copies = 1) {
    $keyword = 'http://schemas.microsoft.com/windows/2003/08/printing/printschemakeywords'
    $mode = if ($config.mode -eq 'borderless') { 'borderless' } else { 'bordered' }
    $profile = Get-NativePrintProfile $queue $directory $mode
    $ticket = Resolve-PrintPaper $queue $profile.ticket
    $ticket = Resolve-PrintChoice $queue $ticket 'PageMediaType' $config.media 'media type'
    $border = if ($mode -eq 'borderless') { 'Borderless' } else { 'None' }
    $delta = [System.Printing.PrintTicket]::new()
    $delta.PageOrientation = $orientation
    $delta.CopyCount = $copies
    $choices = Read-PrintXml ($queue.GetPrintCapabilitiesAsXml($ticket))
    $borderOptions = @(Get-PrintOptions $choices 'PageBorderless')
    if ($mode -eq 'borderless' -or $borderOptions.Count -gt 0) { $delta.PageBorderless = $border }
    $ticket = $queue.MergeAndValidatePrintTicket($ticket, $delta).ValidatedPrintTicket
    $ticket = Resolve-PrintChoice $queue $ticket 'PageOutputQuality' $config.quality 'print quality'
    $ticket = Resolve-PrintChoice $queue $ticket 'PageResolution' $config.resolution 'resolution'
    if ($ticket.CopyCount -ne $copies -and ($copies -ne 1 -or $null -ne $ticket.CopyCount)) {
        throw 'The Windows driver did not retain the requested number of copies.'
    }
    foreach ($entry in @(@('PageMediaType', $config.media), @('PageOutputQuality', $config.quality), @('PageResolution', $config.resolution))) {
        if ($entry[1] -and (Get-SelectedPrintId $ticket $entry[0]) -ne $entry[1]) {
            throw 'The driver changed one of the selected settings. Choose a compatible paper, quality and resolution.'
        }
    }
    if (($mode -eq 'borderless' -and $ticket.PageBorderless -ne 'Borderless') -or
        ($mode -eq 'bordered' -and $ticket.PageBorderless -eq 'Borderless')) {
        throw 'The driver rejected the requested print mode for this paper and media type.'
    }
    $cap = $queue.GetPrintCapabilities($ticket)
    $width = $cap.OrientedPageMediaWidth
    $height = $cap.OrientedPageMediaHeight
    if ($ticket.PageOrientation -ne $orientation -or -not (Test-FourBySix ($width * 25400 / 96) ($height * 25400 / 96))) {
        throw 'The driver did not retain the requested 4 x 6 in paper and orientation.'
    }
    $area = $cap.PageImageableArea
    if (-not $area -or $area.ExtentWidth -le 0 -or $area.ExtentHeight -le 0) {
        throw 'The driver did not report a usable printable area.'
    }
    if ($mode -eq 'borderless' -and ($area.OriginWidth -gt 0.5 -or $area.OriginHeight -gt 0.5 -or
        $area.OriginWidth + $area.ExtentWidth -lt $width - 0.5 -or
        $area.OriginHeight + $area.ExtentHeight -lt $height - 0.5)) {
        throw 'The validated driver configuration does not cover the full sheet.'
    }
    [pscustomobject]@{
        ticket = $ticket; width = $width; height = $height; native_profile = $profile.saved
        area = [Windows.Rect]::new($area.OriginWidth, $area.OriginHeight, $area.ExtentWidth, $area.ExtentHeight)
    }
}

function Get-PhotoRectangle($job, $config, [string]$layout, [double]$width, [double]$height) {
    $pageWidth = $job.width
    $pageHeight = $job.height
    if ($config.mode -eq 'borderless') {
        $scale = [Math]::Max($pageWidth / $width, $pageHeight / $height)
        $x = ($pageWidth - $width * $scale) * @{start=0; center=0.5; end=1}[$config.crop_x]
        $y = ($pageHeight - $height * $scale) * @{start=0; center=0.5; end=1}[$config.crop_y]
    } else {
        # Largest rectangle centered on the physical sheet that fits both hardware edges.
        $area = $job.area
        $safeWidth = $pageWidth - 2 * [Math]::Max(0, [Math]::Max($area.Left, $pageWidth - $area.Right))
        $safeHeight = $pageHeight - 2 * [Math]::Max(0, [Math]::Max($area.Top, $pageHeight - $area.Bottom))
        if ($layout -eq 'Filmstrip') { $safeWidth = [Math]::Min(192, $safeWidth) }
        if ($layout -eq 'HorizontalStrip') { $safeHeight = [Math]::Min(192, $safeHeight) }
        if ($safeWidth -le 0 -or $safeHeight -le 0) { throw 'The driver has no centered printable area.' }
        $scale = [Math]::Min($safeWidth / $width, $safeHeight / $height)
        $x = ($pageWidth - $width * $scale) / 2
        $y = ($pageHeight - $height * $scale) / 2
    }
    return [Windows.Rect]::new($x, $y, $width * $scale, $height * $scale)
}
