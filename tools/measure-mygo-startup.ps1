param(
    [Parameter(Mandatory)][string]$AppDirectory,
    [ValidateRange(1, 30)][int]$Runs = 5
)

$ErrorActionPreference = 'Stop'
$app = (Resolve-Path -LiteralPath $AppDirectory).Path
$marker = Join-Path $app 'desket-portable.json'
if (!(Test-Path -LiteralPath $marker -PathType Leaf)) {
    throw 'Pass the directory of a packaged Windows application.'
}

$runRoot = [IO.Directory]::CreateTempSubdirectory('desket-startup-').FullName
$samples = [System.Collections.Generic.List[double]]::new()
try {
    for ($index = 1; $index -le $Runs; $index++) {
        $profile = Join-Path $runRoot "profile-$index"
        $start = [Diagnostics.ProcessStartInfo]::new((Join-Path $app 'desket-go.exe'))
        $start.WorkingDirectory = $app
        $start.ArgumentList.Add('--profile-root')
        $start.ArgumentList.Add($profile)
        $start.RedirectStandardError = $true
        $start.UseShellExecute = $false
        $clock = [Diagnostics.Stopwatch]::StartNew()
        $process = [Diagnostics.Process]::Start($start)
        try {
            $errors = $process.StandardError.ReadToEndAsync()
            while ($clock.Elapsed.TotalSeconds -lt 25) {
                $process.Refresh()
                if ($process.HasExited) { throw "Desket exited with $($process.ExitCode). $($errors.GetAwaiter().GetResult())" }
                if ($process.MainWindowHandle -ne [IntPtr]::Zero) { break }
                Start-Sleep -Milliseconds 10
            }
            if ($process.MainWindowHandle -eq [IntPtr]::Zero) { throw 'Timed out waiting for the management window.' }
            $samples.Add([Math]::Round($clock.Elapsed.TotalMilliseconds, 1))
            if (!$process.CloseMainWindow() -or !$process.WaitForExit(10000) -or $process.ExitCode -ne 0) {
                throw 'The measurement instance did not shut down cleanly.'
            }
        } finally {
            if (!$process.HasExited) {
                $process.Kill($true)
                $process.WaitForExit()
            }
            $process.Dispose()
        }
    }
    $inventory = Get-ChildItem -LiteralPath $app -Recurse -File | Measure-Object -Property Length -Sum
    $ordered = @($samples | Sort-Object)
    $median = ($ordered[[int][Math]::Floor(($Runs - 1) / 2)] + $ordered[[int][Math]::Floor($Runs / 2)]) / 2
    [pscustomobject]@{
        appDirectory = $app
        version = (Get-Content -LiteralPath $marker -Raw -Encoding utf8 | ConvertFrom-Json).version
        platform = [Runtime.InteropServices.RuntimeInformation]::OSDescription
        files = $inventory.Count
        bytes = [long]$inventory.Sum
        freshProfileWindowVisibleMs = $samples.ToArray()
        medianMs = [Math]::Round($median, 1)
    } | ConvertTo-Json
} finally {
    $resolved = (Resolve-Path -LiteralPath $runRoot).Path
    $expectedParent = (Resolve-Path -LiteralPath ([IO.Path]::GetTempPath())).Path.TrimEnd('\')
    if ([IO.Path]::GetDirectoryName($resolved) -eq $expectedParent -and [IO.Path]::GetFileName($resolved).StartsWith('desket-startup-')) {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}
