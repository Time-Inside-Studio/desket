$ErrorActionPreference = 'Stop'
$taskRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
try {
  $release = Get-Content -LiteralPath (Join-Path $taskRoot 'current-release.json') -Raw -Encoding UTF8 | ConvertFrom-Json
  $target = [IO.Path]::GetFullPath((Join-Path $taskRoot $release.executable))
  if (-not $target.StartsWith($taskRoot + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) { throw 'Release path leaves the workspace.' }
  if (-not (Test-Path -LiteralPath $target -PathType Leaf)) { throw 'Current release is missing. Check current-release.json; old releases have been preserved.' }
  Start-Process -FilePath $target -WorkingDirectory (Split-Path -Parent $target) -WindowStyle Hidden
} catch {
  Add-Type -AssemblyName PresentationFramework
  [Windows.MessageBox]::Show($_.Exception.Message, 'ExampleCharacter launcher') | Out-Null
  exit 1
}
