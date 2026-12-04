$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$root = Split-Path $PSScriptRoot -Parent
$assetsDir = Join-Path $root 'assets'
$androidDrawable = Join-Path $root 'android\res\drawable'
New-Item -ItemType Directory -Path $assetsDir, $androidDrawable -Force | Out-Null

function Render-GuangBitmap([int]$size) {
    $bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.Clear([System.Drawing.Color]::Transparent)

    $pad = [float]($size * 0.04)
    $rect = New-Object System.Drawing.RectangleF($pad, $pad, ($size - 2 * $pad), ($size - 2 * $pad))
    $radius = [float]($size * 0.22)
    $diam = $radius * 2
    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $path.AddArc($rect.X, $rect.Y, $diam, $diam, 180, 90)
    $path.AddArc($rect.Right - $diam, $rect.Y, $diam, $diam, 270, 90)
    $path.AddArc($rect.Right - $diam, $rect.Bottom - $diam, $diam, $diam, 0, 90)
    $path.AddArc($rect.X, $rect.Bottom - $diam, $diam, $diam, 90, 90)
    $path.CloseFigure()

    # Pure white background with clean subtle border
    $bgBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 255, 255, 255))
    $g.FillPath($bgBrush, $path)

    $borderWidth = [Math]::Max(1.0, [float]($size * 0.022))
    $borderPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 212, 224, 217), $borderWidth)
    $g.DrawPath($borderPen, $path)

    # Crisp emerald green 「广」 character centered optically
    $fontSize = [float]($size * 0.62)
    $font = New-Object System.Drawing.Font("Microsoft YaHei UI", $fontSize, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $textBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 22, 128, 72))
    $sf = New-Object System.Drawing.StringFormat
    $sf.Alignment = [System.Drawing.StringAlignment]::Center
    $sf.LineAlignment = [System.Drawing.StringAlignment]::Center

    # Slight vertical optical adjustment for CJK glyph centering
    $textRect = New-Object System.Drawing.RectangleF(0, ($size * 0.03), $size, $size)
    $g.DrawString("广", $font, $textBrush, $textRect, $sf)

    $sf.Dispose(); $textBrush.Dispose(); $font.Dispose()
    $borderPen.Dispose(); $bgBrush.Dispose(); $path.Dispose(); $g.Dispose()
    return $bmp
}

# 1. Save 512x512 master PNG
$master = Render-GuangBitmap 512
$pngPath = Join-Path $assetsDir 'icon.png'
$master.Save($pngPath, [System.Drawing.Imaging.ImageFormat]::Png)
$master.Dispose()

# 2. Save Android 192x192 launcher PNG and remove old vector xml
$androidBmp = Render-GuangBitmap 192
$androidPng = Join-Path $androidDrawable 'ic_launcher.png'
$androidBmp.Save($androidPng, [System.Drawing.Imaging.ImageFormat]::Png)
$androidBmp.Dispose()
$oldXml = Join-Path $androidDrawable 'ic_launcher.xml'
if (Test-Path -LiteralPath $oldXml) { Remove-Item -LiteralPath $oldXml -Force }

# 3. Build multi-resolution Windows ICO (PNG-compressed frames: 16, 32, 48, 64, 128, 256)
$sizes = @(16, 32, 48, 64, 128, 256)
$frames = @()
foreach ($s in $sizes) {
    $b = Render-GuangBitmap $s
    $ms = New-Object System.IO.MemoryStream
    $b.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
    $frames += ,@($s, $ms.ToArray())
    $ms.Dispose(); $b.Dispose()
}

$icoPath = Join-Path $assetsDir 'icon.ico'
$fs = [System.IO.File]::Create($icoPath)
$bw = New-Object System.IO.BinaryWriter($fs)
try {
    # ICONDIR header
    $bw.Write([UInt16]0)
    $bw.Write([UInt16]1)
    $bw.Write([UInt16]$frames.Count)
    $offset = 6 + 16 * $frames.Count
    foreach ($f in $frames) {
        $dim = if ($f[0] -ge 256) { [byte]0 } else { [byte]$f[0] }
        $bytes = $f[1]
        $bw.Write($dim)
        $bw.Write($dim)
        $bw.Write([byte]0)
        $bw.Write([byte]0)
        $bw.Write([UInt16]1)
        $bw.Write([UInt16]32)
        $bw.Write([UInt32]$bytes.Length)
        $bw.Write([UInt32]$offset)
        $offset += $bytes.Length
    }
    foreach ($f in $frames) {
        $bw.Write([byte[]]$f[1])
    }
} finally {
    $bw.Dispose(); $fs.Dispose()
}

Write-Host "Generated unified icons: $pngPath, $icoPath, $androidPng"
