# Generates the KazeMenu Open Graph share image (1200 x 630).
# Windows-only: uses System.Drawing, available in Windows PowerShell 5.1.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$root = Split-Path -Parent $PSScriptRoot
$iconPath = Join-Path $root 'public/icons/kazemenu-512.png'
$phonePath = Join-Path $root 'public/assets/Phone Menu.png'
$outputPath = Join-Path $root 'public/og-image.png'

$width = 1200
$height = 630
$cream = [System.Drawing.ColorTranslator]::FromHtml('#FFFDF9')
$orange = [System.Drawing.ColorTranslator]::FromHtml('#FF5232')
$ink = [System.Drawing.ColorTranslator]::FromHtml('#111111')
$muted = [System.Drawing.ColorTranslator]::FromHtml('#4A4641')
$line = [System.Drawing.ColorTranslator]::FromHtml('#E7DFD6')
$peach = [System.Drawing.ColorTranslator]::FromHtml('#FFE9E1')
$white = [System.Drawing.Color]::White

function New-RoundedPath([single]$x, [single]$y, [single]$w, [single]$h, [single]$r) {
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = $r * 2
  $path.AddArc($x, $y, $d, $d, 180, 90)
  $path.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $path.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
  $path.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $path.CloseFigure()
  return $path
}

function Draw-RoundedRect($g, $pen, [single]$x, [single]$y, [single]$w, [single]$h, [single]$r) {
  $path = New-RoundedPath $x $y $w $h $r
  $g.DrawPath($pen, $path)
  $path.Dispose()
}

$bitmap = New-Object System.Drawing.Bitmap $width, $height
$g = [System.Drawing.Graphics]::FromImage($bitmap)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit

# Warm cream canvas matching the public site.
$bg = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
  (New-Object System.Drawing.Point 0, 0),
  (New-Object System.Drawing.Point $width, $height),
  $cream,
  [System.Drawing.ColorTranslator]::FromHtml('#FFF4EC')
)
$g.FillRectangle($bg, 0, 0, $width, $height)
$bg.Dispose()

# Soft organic accent behind the app artwork.
$peachBrush = New-Object System.Drawing.SolidBrush $peach
$g.FillEllipse($peachBrush, 670, -110, 600, 600)
$g.FillEllipse($peachBrush, 910, 360, 340, 340)
$peachBrush.Dispose()

$orangeBrush = New-Object System.Drawing.SolidBrush $orange
$g.FillEllipse($orangeBrush, 1054, 82, 20, 20)
$g.FillEllipse($orangeBrush, 1102, 124, 9, 9)

# Top rule and orange punctuation.
$linePen = New-Object System.Drawing.Pen $line, 1
$g.DrawLine($linePen, 72, 150, 690, 150)
$linePen.Dispose()
$g.FillRectangle($orangeBrush, 72, 144, 54, 8)

# App icon + wordmark.
$icon = [System.Drawing.Image]::FromFile($iconPath)
$iconClip = New-RoundedPath 72 56 68 68 15
$g.SetClip($iconClip)
$g.DrawImage($icon, 72, 56, 68, 68)
$g.ResetClip()
$iconClip.Dispose()
$icon.Dispose()
$iconBorder = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(30, 17, 17, 17)), 1
Draw-RoundedRect $g $iconBorder 72 56 68 68 15
$iconBorder.Dispose()

$brandFont = New-Object System.Drawing.Font('Segoe UI', 34, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
$inkBrush = New-Object System.Drawing.SolidBrush $ink
$g.DrawString('KazeMenu', $brandFont, $inkBrush, [single]156, [single]69)

# Headline using the same wording as the home page.
$headlineFont = New-Object System.Drawing.Font('Georgia', 54, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
$g.DrawString('A better way to', $headlineFont, $inkBrush, [single]70, [single]184)
$g.DrawString('bring your restaurant', $headlineFont, $inkBrush, [single]70, [single]250)
$g.DrawString('online.', $headlineFont, $orangeBrush, [single]70, [single]316)

# Supporting line from the home hero.
$bodyFont = New-Object System.Drawing.Font('Segoe UI', 20, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
$mutedBrush = New-Object System.Drawing.SolidBrush $muted
$g.DrawString('Give guests an easy way to browse your menu and order from', $bodyFont, $mutedBrush, [single]74, [single]402)
$g.DrawString('their table, while your team manages everything in one place.', $bodyFont, $mutedBrush, [single]74, [single]436)

# Website lockup.
$g.FillRectangle($orangeBrush, 74, 558, 30, 3)
$urlFont = New-Object System.Drawing.Font('Segoe UI', 19, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
$g.DrawString('kazemenu.vercel.app', $urlFont, $inkBrush, [single]120, [single]540)

# Actual phone artwork used on the home page.
$phone = [System.Drawing.Image]::FromFile($phonePath)
$g.DrawImage($phone, 690, 112, 486, 423)
$phone.Dispose()

# Bottom edge punctuation.
$g.FillRectangle($orangeBrush, 0, $height - 10, $width, 10)

$g.Dispose()
$bitmap.Save($outputPath, [System.Drawing.Imaging.ImageFormat]::Png)
$bitmap.Dispose()

Write-Output "Saved $outputPath"
