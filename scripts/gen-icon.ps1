$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$root = Split-Path $PSScriptRoot -Parent
$assetsDir = Join-Path $root 'assets'
$androidResDir = Join-Path $root 'android\res\drawable'
New-Item -ItemType Directory -Path $assetsDir -Force | Out-Null
New-Item -ItemType Directory -Path $androidResDir -Force | Out-Null

function New-RoundRectPath([float]$x, [float]$y, [float]$w, [float]$h, [float]$r) {
    $rr = [Math]::Min($r, [Math]::Min($w / 2.0, $h / 2.0))
    $d = $rr * 2.0
    $p = New-Object System.Drawing.Drawing2D.GraphicsPath
    if ($d -le 0.5) {
        $p.AddRectangle((New-Object System.Drawing.RectangleF($x, $y, $w, $h)))
        return $p
    }
    $p.AddArc($x, $y, $d, $d, 180, 90)
    $p.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
    $p.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
    $p.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
    $p.CloseFigure()
    return $p
}

function Render-LiquidGlassBadge([int]$size) {
    $bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
    $g.Clear([System.Drawing.Color]::Transparent)

    $s = [float]($size / 512.0)

    # 1. Main iOS Squircle with 3-stop Apple Blue -> Electric Blue -> Cyan liquid gradient
    $outerPath = New-RoundRectPath (18 * $s) (18 * $s) (476 * $s) (476 * $s) (114 * $s)
    $bgRect = New-Object System.Drawing.RectangleF((18 * $s), (18 * $s), (476 * $s), (476 * $s))
    $bgBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
        (New-Object System.Drawing.PointF((18 * $s), (18 * $s))),
        (New-Object System.Drawing.PointF((494 * $s), (494 * $s))),
        [System.Drawing.Color]::FromArgb(255, 26, 140, 255),
        [System.Drawing.Color]::FromArgb(255, 6, 182, 212)
    )
    $cb = New-Object System.Drawing.Drawing2D.ColorBlend(3)
    $cb.Colors = @(
        [System.Drawing.Color]::FromArgb(255, 26, 140, 255),
        [System.Drawing.Color]::FromArgb(255, 0, 102, 245),
        [System.Drawing.Color]::FromArgb(255, 6, 182, 212)
    )
    $cb.Positions = @(0.0, 0.52, 1.0)
    $bgBrush.InterpolationColors = $cb
    $g.FillPath($bgBrush, $outerPath)

    # 2. Top-left radial specular liquid glow (clipped to squircle)
    $state = $g.Save()
    $g.SetClip($outerPath)
    $glowPath = New-Object System.Drawing.Drawing2D.GraphicsPath
    $glowPath.AddEllipse((-120 * $s), (-120 * $s), (540 * $s), (540 * $s))
    $glowBrush = New-Object System.Drawing.Drawing2D.PathGradientBrush($glowPath)
    $glowBrush.CenterColor = [System.Drawing.Color]::FromArgb(148, 147, 229, 255)
    $glowBrush.SurroundColors = @([System.Drawing.Color]::FromArgb(0, 0, 102, 245))
    $g.FillPath($glowBrush, $glowPath)
    $glowBrush.Dispose(); $glowPath.Dispose()
    $g.Restore($state)

    # Subtle inner glass rim highlight
    $rimPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(84, 255, 255, 255), [Math]::Max(1.0, (5.0 * $s)))
    $rimPath = New-RoundRectPath (21 * $s) (21 * $s) (470 * $s) (470 * $s) (111 * $s)
    $g.DrawPath($rimPen, $rimPath)

    # 3. Floating frosted glass calendar card
    $cardPath = New-RoundRectPath (96 * $s) (108 * $s) (320 * $s) (296 * $s) (56 * $s)
    $cardBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
        (New-Object System.Drawing.PointF((96 * $s), (108 * $s))),
        (New-Object System.Drawing.PointF((380 * $s), (404 * $s))),
        [System.Drawing.Color]::FromArgb(116, 255, 255, 255),
        [System.Drawing.Color]::FromArgb(44, 255, 255, 255)
    )
    $g.FillPath($cardBrush, $cardPath)
    $cardPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(148, 255, 255, 255), [Math]::Max(1.0, (4.0 * $s)))
    $g.DrawPath($cardPen, $cardPath)

    # 4. Calendar binder rings
    $ringBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(236, 255, 255, 255))
    $r1 = New-RoundRectPath (166 * $s) (84 * $s) (30 * $s) (54 * $s) (15 * $s)
    $r2 = New-RoundRectPath (316 * $s) (84 * $s) (30 * $s) (54 * $s) (15 * $s)
    $g.FillPath($ringBrush, $r1)
    $g.FillPath($ringBrush, $r2)

    # Header divider line
    $divPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(92, 255, 255, 255), [Math]::Max(1.0, (4.0 * $s)))
    $divPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
    $divPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
    $g.DrawLine($divPen, (126 * $s), (184 * $s), (386 * $s), (184 * $s))

    # 5. Course capsules (active bright white + soft translucent pills + glowing cyan status dot)
    $pill1Path = New-RoundRectPath (132 * $s) (212 * $s) (114 * $s) (68 * $s) (22 * $s)
    $pill1Brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
        (New-Object System.Drawing.PointF((132 * $s), (212 * $s))),
        (New-Object System.Drawing.PointF((246 * $s), (280 * $s))),
        [System.Drawing.Color]::FromArgb(255, 255, 255, 255),
        [System.Drawing.Color]::FromArgb(255, 224, 242, 254)
    )
    $g.FillPath($pill1Brush, $pill1Path)

    $pill2Path = New-RoundRectPath (266 * $s) (212 * $s) (114 * $s) (68 * $s) (22 * $s)
    $pill2Brush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(92, 255, 255, 255))
    $g.FillPath($pill2Brush, $pill2Path)

    $pill3Path = New-RoundRectPath (132 * $s) (298 * $s) (166 * $s) (64 * $s) (22 * $s)
    $pill3Brush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(124, 255, 255, 255))
    $g.FillPath($pill3Brush, $pill3Path)

    $dotRect = New-Object System.Drawing.RectangleF((320 * $s), (302 * $s), (56 * $s), (56 * $s))
    $dotBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 56, 189, 248))
    $dotPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(232, 255, 255, 255), [Math]::Max(1.0, (5.0 * $s)))
    $g.FillEllipse($dotBrush, $dotRect)
    $g.DrawEllipse($dotPen, $dotRect)

    $dotPen.Dispose(); $dotBrush.Dispose()
    $pill3Brush.Dispose(); $pill3Path.Dispose()
    $pill2Brush.Dispose(); $pill2Path.Dispose()
    $pill1Brush.Dispose(); $pill1Path.Dispose()
    $divPen.Dispose(); $r2.Dispose(); $r1.Dispose(); $ringBrush.Dispose()
    $cardPen.Dispose(); $cardBrush.Dispose(); $cardPath.Dispose()
    $rimPen.Dispose(); $rimPath.Dispose()
    $bgBrush.Dispose(); $outerPath.Dispose()
    $g.Dispose()
    return $bmp
}

# 1. Save 512x512 master PNG (Electron & Android)
$master = Render-LiquidGlassBadge 512
$pngPath = Join-Path $assetsDir 'icon.png'
$androidIconPath = Join-Path $androidResDir 'ic_launcher.png'
$master.Save($pngPath, [System.Drawing.Imaging.ImageFormat]::Png)
$master.Save($androidIconPath, [System.Drawing.Imaging.ImageFormat]::Png)
$master.Dispose()

# 2. Build multi-resolution Windows ICO (16, 32, 48, 64, 128, 256)
$sizes = @(16, 32, 48, 64, 128, 256)
$frames = @()
foreach ($sz in $sizes) {
    $b = Render-LiquidGlassBadge $sz
    $ms = New-Object System.IO.MemoryStream
    $b.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
    $frames += ,@($sz, $ms.ToArray())
    $ms.Dispose(); $b.Dispose()
}

$icoPath = Join-Path $assetsDir 'icon.ico'
$fs = [System.IO.File]::Create($icoPath)
$bw = New-Object System.IO.BinaryWriter($fs)
try {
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

Write-Host "Generated Liquid Glass icons: $pngPath, $icoPath, $androidIconPath"
