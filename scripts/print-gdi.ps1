Add-Type -AssemblyName System.Drawing
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class BoothPrintDevice {
    [DllImport("gdi32.dll")] public static extern int GetDeviceCaps(IntPtr dc, int index);
    [DllImport("kernel32.dll")] public static extern IntPtr GlobalLock(IntPtr handle);
    [DllImport("kernel32.dll")] public static extern bool GlobalUnlock(IntPtr handle);
    [DllImport("kernel32.dll")] public static extern IntPtr GlobalFree(IntPtr handle);
}
'@

function Set-BoothDevMode($document, $queue, $ticket) {
    $converter = [System.Printing.Interop.PrintTicketConverter]::new($queue.FullName, 1)
    try {
        $bytes = $converter.ConvertPrintTicketToDevMode($ticket, [System.Printing.Interop.BaseDevModeType]::UserDefault)
        $pointer = [Runtime.InteropServices.Marshal]::AllocHGlobal($bytes.Length)
        try {
            [Runtime.InteropServices.Marshal]::Copy($bytes, 0, $pointer, $bytes.Length)
            $document.PrinterSettings.SetHdevmode($pointer)
            $document.DefaultPageSettings.SetHdevmode($pointer)
        } finally { [Runtime.InteropServices.Marshal]::FreeHGlobal($pointer) }
        # Check the driver's mode after GDI has applied both sets of settings.
        $handle = $document.PrinterSettings.GetHdevmode($document.DefaultPageSettings)
        try {
            $pointer = [BoothPrintDevice]::GlobalLock($handle)
            if ($pointer -eq [IntPtr]::Zero) { throw 'Could not read the applied Windows print settings.' }
            try {
                $length = [Runtime.InteropServices.Marshal]::ReadInt16($pointer, 68) +
                    [Runtime.InteropServices.Marshal]::ReadInt16($pointer, 70)
                $applied = [byte[]]::new($length)
                [Runtime.InteropServices.Marshal]::Copy($pointer, $applied, 0, $length)
            } finally { $null = [BoothPrintDevice]::GlobalUnlock($handle) }
        } finally { $null = [BoothPrintDevice]::GlobalFree($handle) }
        $effective = $converter.ConvertDevModeToPrintTicket($applied)
        $copies = if ($ticket.CopyCount) { $ticket.CopyCount } else { 1 }
        if ($document.PrinterSettings.Copies -ne $copies -or
            ($effective.CopyCount -ne $copies -and ($copies -ne 1 -or $null -ne $effective.CopyCount))) {
            throw 'The GDI driver did not retain the requested number of copies.'
        }
        foreach ($feature in 'PageMediaSize','PageOrientation','PageBorderless','PageMediaType','PageOutputQuality','PageResolution') {
            if ((Get-SelectedPrintId $effective $feature) -ne (Get-SelectedPrintId $ticket $feature)) {
                throw "The GDI driver changed the validated $feature setting."
            }
        }
    } finally { $converter.Dispose() }
}

function New-BoothPrintDocument($queue, $job, $rect, $image, [string]$name, [bool]$preview) {
    $document = [Drawing.Printing.PrintDocument]::new()
    try {
        $document.DocumentName = $name
        $document.PrinterSettings.PrinterName = $queue.Name
        Set-BoothDevMode $document $queue $job.ticket
        $document.OriginAtMargins = $false
        $document.PrintController = if ($preview) { [Drawing.Printing.PreviewPrintController]::new() }
            else { [Drawing.Printing.StandardPrintController]::new() }
        $draw = {
            param($sender, $event)
            $graphics = $event.Graphics
            $dc = $graphics.GetHdc()
            try {
                $dpiX = [BoothPrintDevice]::GetDeviceCaps($dc, 88)
                $dpiY = [BoothPrintDevice]::GetDeviceCaps($dc, 90)
                if ($dpiX -le 0 -or $dpiY -le 0) { throw 'Could not read the printer device scale.' }
                $offsetX = [BoothPrintDevice]::GetDeviceCaps($dc, 112) * 100.0 / $dpiX
                $offsetY = [BoothPrintDevice]::GetDeviceCaps($dc, 113) * 100.0 / $dpiY
            } finally { $graphics.ReleaseHdc($dc) }
            $area = [Drawing.RectangleF]::new(
                $rect.X * 100 / 96 - $offsetX, $rect.Y * 100 / 96 - $offsetY,
                $rect.Width * 100 / 96, $rect.Height * 100 / 96)
            $graphics.PageUnit = [Drawing.GraphicsUnit]::Display
            $graphics.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
            $graphics.DrawImage($image, $area)
            $event.HasMorePages = $false
        }.GetNewClosure()
        $document.add_PrintPage($draw)
        return $document
    } catch {
        $document.Dispose()
        throw
    }
}
