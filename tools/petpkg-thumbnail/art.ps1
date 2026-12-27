$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$logo = [Drawing.Image]::FromFile((Resolve-Path '../../assets/icon.png').Path)
$ink = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#1D1815'))
$charcoal = [Drawing.ColorTranslator]::FromHtml('#3B322C')
$paper = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#FAF8F5'))
$stoneLeft = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#EFE9E1'))
$stoneRight = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#DFD7CC'))
$frameFill = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#F2EEE9'))
$frameStroke = [Drawing.ColorTranslator]::FromHtml('#DDD6CE')
$tapeTop = [Drawing.SolidBrush]::new([Drawing.Color]::FromArgb(217, 199, 158, 107))
$tapeSide = [Drawing.SolidBrush]::new([Drawing.Color]::FromArgb(230, 178, 136, 85))
$shadowSoft = [Drawing.SolidBrush]::new([Drawing.Color]::FromArgb(24, 29, 24, 21))
$badgeShadow = [Drawing.SolidBrush]::new([Drawing.Color]::FromArgb(36, 29, 24, 21))
$center = [Drawing.StringFormat]::new()
$center.Alignment = $center.LineAlignment = 'Center'

function RoundedRectPath([float]$x, [float]$y, [float]$w, [float]$h, [float]$r) {
  $d = $r * 2
  $path = [Drawing.Drawing2D.GraphicsPath]::new()
  $path.AddArc($x, $y, $d, $d, 180, 90)
  $path.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $path.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
  $path.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $path.CloseFigure()
  return $path
}

function Canvas($width, $height, $file, $draw) {
  $bitmap = [Drawing.Bitmap]::new($width, $height)
  $graphics = [Drawing.Graphics]::FromImage($bitmap)
  try {
    $graphics.SmoothingMode = 'AntiAlias'
    $graphics.InterpolationMode = 'HighQualityBicubic'
    $graphics.PixelOffsetMode = 'HighQuality'
    $graphics.TextRenderingHint = 'AntiAliasGridFit'
    & $draw $graphics
    $format = if ($file.EndsWith('.bmp')) { [Drawing.Imaging.ImageFormat]::Bmp } else { [Drawing.Imaging.ImageFormat]::Png }
    $bitmap.Save((Join-Path $env:DESKET_ART $file), $format)
  } finally { $graphics.Dispose(); $bitmap.Dispose() }
}

function Caption($graphics, $text, $size, $brush, $left, $top, $family = 'Microsoft YaHei UI') {
  $font = [Drawing.Font]::new($family, $size, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
  try { $graphics.DrawString($text, $font, $brush, [Drawing.PointF]::new($left, $top), $center) }
  finally { $font.Dispose() }
}

# Fallback package cube aligned with Desket warm charcoal & stone palette
Canvas 360 360 'package.png' {
  param($graphics)
  $graphics.FillEllipse($shadowSoft, 62, 302, 236, 40)
  $corners = [Drawing.Point[]]@('180,34','316,104','316,248','180,318','44,248','44,104')
  $graphics.FillPolygon($paper, [Drawing.Point[]]@('180,34','316,104','180,176','44,104'))
  $graphics.FillPolygon($stoneLeft, [Drawing.Point[]]@('44,104','180,176','180,318','44,248'))
  $graphics.FillPolygon($stoneRight, [Drawing.Point[]]@('316,104','180,176','180,318','316,248'))
  $graphics.FillPolygon($tapeTop, [Drawing.Point[]]@('103,74','139,55','275,126','239,145'))
  $graphics.FillPolygon($tapeSide, [Drawing.Point[]]@('239,145','275,126','275,186','239,205'))

  $innerPen = [Drawing.Pen]::new($charcoal, 8)
  $innerPen.StartCap = $innerPen.EndCap = 'Round'
  $innerPen.LineJoin = 'Round'
  $graphics.DrawLines($innerPen, [Drawing.Point[]]@('44,104','180,176','316,104'))
  $graphics.DrawLine($innerPen, 180, 176, 180, 318)
  $innerPen.Dispose()

  $outerPen = [Drawing.Pen]::new($ink, 10)
  $outerPen.LineJoin = 'Round'
  $graphics.DrawPolygon($outerPen, $corners)
  $outerPen.Dispose()
}

$labels = @{ character='角色'; collection='集合'; appearance='外观'; media='媒体'; story='剧情'; theme='主题'; animation='动画'; plugin='插件' }
foreach ($kind in $labels.Keys) {
  Canvas 512 160 "$kind.png" {
    param($graphics)
    # Soft bottom scrim for contrast over full-bleed character portraits
    $scrimRect = [Drawing.Rectangle]::new(0, 24, 512, 136)
    $scrim = [Drawing.Drawing2D.LinearGradientBrush]::new(
      $scrimRect,
      [Drawing.Color]::FromArgb(0, 29, 24, 21),
      [Drawing.Color]::FromArgb(42, 29, 24, 21),
      [Drawing.Drawing2D.LinearGradientMode]::Vertical
    )
    $graphics.FillRectangle($scrim, $scrimRect)
    $scrim.Dispose()

    # Left category capsule
    $pillPath = RoundedRectPath 20 52 196 88 44
    $pillPen = [Drawing.Pen]::new($paper, 4)
    $graphics.FillPath($ink, $pillPath)
    $graphics.DrawPath($pillPen, $pillPath)
    $pillPen.Dispose()
    $pillPath.Dispose()
    Caption $graphics $labels[$kind] 54 $paper 118 98 'Microsoft YaHei UI'

    # Right official Desket framed squircle badge
    $shadowPath = RoundedRectPath 364 18 128 128 30
    $graphics.FillPath($badgeShadow, $shadowPath)
    $shadowPath.Dispose()

    $badgePath = RoundedRectPath 364 14 128 128 30
    $badgePen = [Drawing.Pen]::new($frameStroke, 4)
    $graphics.FillPath($frameFill, $badgePath)
    $graphics.DrawPath($badgePen, $badgePath)
    $badgePen.Dispose()
    $badgePath.Dispose()

    $graphics.DrawImage($logo, 381, 31, 94, 94)
  }
}
$logo.Dispose()
