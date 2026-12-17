$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$logo = [Drawing.Image]::FromFile((Resolve-Path '../../assets/icon.png').Path)
$ink = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#29272C'))
$paper = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#FFF8EA'))
$gold = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#FFCA72'))
$center = [Drawing.StringFormat]::new()
$center.Alignment = $center.LineAlignment = 'Center'
function Canvas($width, $height, $file, $draw) {
  $bitmap = [Drawing.Bitmap]::new($width, $height)
  $graphics = [Drawing.Graphics]::FromImage($bitmap)
  try {
    $graphics.SmoothingMode = 'AntiAlias'
    $graphics.InterpolationMode = 'HighQualityBicubic'
    $graphics.TextRenderingHint = 'AntiAliasGridFit'
    & $draw $graphics
    $format = if ($file.EndsWith('.bmp')) { [Drawing.Imaging.ImageFormat]::Bmp } else { [Drawing.Imaging.ImageFormat]::Png }
    $bitmap.Save((Join-Path $env:DESKET_ART $file), $format)
  } finally { $graphics.Dispose(); $bitmap.Dispose() }
}
function Caption($graphics, $text, $size, $brush, $left, $top, $family = 'Segoe UI') {
  $font = [Drawing.Font]::new($family, $size, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
  try { $graphics.DrawString($text, $font, $brush, [Drawing.PointF]::new($left, $top), $center) }
  finally { $font.Dispose() }
}
Canvas 328 628 'welcome.bmp' {
  param($graphics)
  $graphics.Clear($paper.Color)
  $graphics.FillEllipse($gold, -70, 86, 400, 400)
  $graphics.DrawImage($logo, 6, 112, 316, 316)
  Caption $graphics 'Desket' 64 $ink 164 538
  Caption $graphics 'TIME INSIDE STUDIO' 17 $ink 164 588
}
Canvas 300 114 'header.bmp' {
  param($graphics)
  $graphics.Clear([Drawing.Color]::White)
  Caption $graphics 'Desket' 42 $ink 105 56
  $graphics.FillEllipse($gold, 196, 15, 84, 84)
  $graphics.DrawImage($logo, 196, 15, 84, 84)
}
Canvas 360 360 'package.png' {
  param($graphics)
  $pen = [Drawing.Pen]::new($ink, 12)
  $pen.LineJoin = 'Round'
  $corners = [Drawing.Point[]]@('180,18','330,95','330,259','180,339','30,259','30,95')
  $graphics.FillPolygon($gold, $corners)
  $graphics.FillPolygon($paper, [Drawing.Point[]]@('180,18','330,95','180,175','30,95'))
  $graphics.DrawPolygon($pen, $corners)
  $graphics.DrawLines($pen, [Drawing.Point[]]@('30,95','180,175','330,95'))
  $graphics.DrawLine($pen, 180, 175, 180, 339)
  $graphics.DrawLines($pen, [Drawing.Point[]]@('105,56','255,135','255,202'))
  $pen.Dispose()
}
$labels = @{ character='角色'; collection='集合'; appearance='外观'; media='媒体'; story='剧情'; theme='主题'; animation='动画'; plugin='插件' }
foreach ($kind in $labels.Keys) {
  Canvas 512 160 "$kind.png" {
    param($graphics)
    $graphics.FillEllipse($ink, 12, 34, 112, 112)
    $graphics.FillRectangle($ink, 68, 34, 104, 112)
    $graphics.FillEllipse($ink, 116, 34, 112, 112)
    Caption $graphics $labels[$kind] 76 $paper 120 88 'Microsoft YaHei UI'
    $graphics.FillEllipse($ink, 350, 0, 152, 152)
    $graphics.FillEllipse($gold, 356, 6, 140, 140)
    $graphics.DrawImage($logo, 362, 12, 128, 128)
  }
}
$logo.Dispose()
