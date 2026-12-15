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
        $start.ArgumentList.Add('--verify-startup')
        $start.ArgumentList.Add('--profile-root')
        $start.ArgumentList.Add($profile)
        $start.RedirectStandardOutput = $true
        $start.RedirectStandardError = $true
        $start.UseShellExecute = $false
        $process = [Diagnostics.Process]::Start($start)
        try {
            $output = $process.StandardOutput.ReadToEndAsync()
            $errors = $process.StandardError.ReadToEndAsync()
            if (!$process.WaitForExit(60000)) { throw 'Desket startup verification timed out.' }
            if ($process.ExitCode -ne 0) {
                throw "Desket exited with $($process.ExitCode). $($errors.GetAwaiter().GetResult())"
            }
            $timing = [regex]::Match($output.GetAwaiter().GetResult(), 'Management page ready in (\d+) ms')
            if (!$timing.Success) { throw 'Missing management page ready timing.' }
            $samples.Add([double]$timing.Groups[1].Value)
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
        freshProfilePageReadyMs = $samples.ToArray()
        medianMs = [Math]::Round($median, 1)
        p95Ms = $ordered[[int][Math]::Ceiling($Runs * 0.95) - 1]
    } | ConvertTo-Json
} finally {
    $resolved = (Resolve-Path -LiteralPath $runRoot).Path
    $expectedParent = (Resolve-Path -LiteralPath ([IO.Path]::GetTempPath())).Path.TrimEnd('\')
    if ([IO.Path]::GetDirectoryName($resolved) -eq $expectedParent -and [IO.Path]::GetFileName($resolved).StartsWith('desket-startup-')) {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}
