param([Parameter(Mandatory=$true)][string]$RunId,[string]$Executable,[switch]$Resume,[switch]$RealIdle,[switch]$VerifyLongSpeech,[switch]$VerifyGenericInteraction,[switch]$VerifyGenericSilent,[switch]$VerifyGenericObserver,[switch]$VerifyGenericFour,[switch]$VerifyGenericSeat,[switch]$VerifyGenericHold,[switch]$VerifyGenericRelease,[switch]$VerifyGenericReleaseFallback,[switch]$VerifyGenericPressure,[switch]$VerifyGenericProfileWorker,[switch]$VerifyGenericBackgroundPressure,[switch]$VerifyGenericBackgroundRelease,[switch]$VerifyGenericBackgroundFailure,[switch]$VerifyGenericReverse,[switch]$VerifyGenericReverseCancel,[switch]$SoftwareRendering,[switch]$Scenario,[switch]$Stage)
$ErrorActionPreference='Stop'
if($RunId -notmatch '^[a-zA-Z0-9-]+$'){throw 'Invalid run ID'}
$projectRoot=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$qaRoot=Join-Path $projectRoot ('qa\multi-chat-production-'+$RunId)
if((Test-Path -LiteralPath $qaRoot) -and -not $Resume){throw 'Use a new run ID'}
if(-not $Resume){
 New-Item -ItemType Directory -Path (Join-Path $qaRoot 'fixtures') -Force | Out-Null
 $packFolder=Join-Path (Split-Path $projectRoot -Parent) '角色包'
 if($Stage){Copy-Item -LiteralPath (Join-Path $packFolder '北野门-1.1.0') -Destination (Join-Path $qaRoot 'fixtures\kitanomon') -Recurse}
 Copy-Item -LiteralPath (Join-Path $packFolder '示例角色B-1.1.0') -Destination (Join-Path $qaRoot 'fixtures\tojiro') -Recurse
 Copy-Item -LiteralPath (Join-Path $packFolder '示例角色C-1.0.0') -Destination (Join-Path $qaRoot 'fixtures\kumade') -Recurse
 if($VerifyGenericFour){
  Copy-Item -LiteralPath (Join-Path $packFolder '示例角色C-1.0.0') -Destination (Join-Path $qaRoot 'fixtures\fourth') -Recurse
  $manifestPath=Join-Path $qaRoot 'fixtures\fourth\character-pack.json'
  $manifest=Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
  $manifest.characterId='qa.synthetic.fourth'
  [IO.File]::WriteAllText($manifestPath,($manifest | ConvertTo-Json -Depth 100),[Text.UTF8Encoding]::new($false))
 }else{Copy-Item -LiteralPath (Join-Path $projectRoot 'docs\package-examples\character\payload') -Destination (Join-Path $qaRoot 'fixtures\fourth') -Recurse}
}
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
$probeArgs=@('--smoke-test','--multi-chat-probe',('"--qa-dir='+$qaRoot+'"'),('"--profile-root='+$qaRoot+'\launch-profile"'))
if($Resume){$probeArgs+='--verify-live-resume'}
if($Scenario){$probeArgs+='--scenario-chat-probe'}
if($Stage){$probeArgs+='--scenario-stage-probe'}
if($RealIdle){$probeArgs+='--verify-real-idle'}
if($VerifyLongSpeech){$probeArgs+='--verify-long-speech'}
if($VerifyGenericInteraction){$probeArgs+='--generic-interaction-probe'}
if($VerifyGenericReverse){$probeArgs+='--generic-interaction-probe';$probeArgs+='--generic-observer-probe';$probeArgs+='--generic-reverse-probe'}
if($VerifyGenericReverseCancel){$probeArgs+='--generic-interaction-probe';$probeArgs+='--generic-reverse-cancel-probe'}
if($VerifyGenericBackgroundFailure){$probeArgs+='--generic-interaction-probe';$probeArgs+='--generic-background-probe';$probeArgs+='--generic-background-fail-probe'}
if($VerifyGenericBackgroundRelease){$probeArgs+='--generic-interaction-probe';$probeArgs+='--generic-observer-probe';$probeArgs+='--generic-seat-probe';$probeArgs+='--generic-release-probe';$probeArgs+='--generic-background-probe'}
if($VerifyGenericBackgroundPressure){$probeArgs+='--generic-interaction-probe';$probeArgs+='--generic-observer-probe';$probeArgs+='--generic-pressure-probe';$probeArgs+='--generic-background-probe'}
if($VerifyGenericProfileWorker){$probeArgs+='--generic-interaction-probe';$probeArgs+='--generic-observer-probe';$probeArgs+='--generic-pressure-probe';$probeArgs+='--generic-profile-worker-probe'}
if($VerifyGenericPressure){$probeArgs+='--generic-interaction-probe';$probeArgs+='--generic-observer-probe';$probeArgs+='--generic-pressure-probe'}
if($VerifyGenericHold){$probeArgs+='--generic-interaction-probe';$probeArgs+='--generic-observer-probe';$probeArgs+='--generic-seat-probe';$probeArgs+='--generic-hold-probe'}
if($VerifyGenericRelease){$probeArgs+='--generic-interaction-probe';$probeArgs+='--generic-observer-probe';$probeArgs+='--generic-seat-probe';$probeArgs+='--generic-release-probe'}
if($VerifyGenericReleaseFallback){$probeArgs+='--generic-interaction-probe';$probeArgs+='--generic-observer-probe';$probeArgs+='--generic-seat-probe';$probeArgs+='--generic-release-probe';$probeArgs+='--generic-release-fallback-probe'}
if($VerifyGenericSeat){$probeArgs+='--generic-interaction-probe';$probeArgs+='--generic-observer-probe';$probeArgs+='--generic-seat-probe'}
if($VerifyGenericObserver){$probeArgs+='--generic-interaction-probe';$probeArgs+='--generic-observer-probe'}
if($VerifyGenericFour){$probeArgs+='--generic-interaction-probe';$probeArgs+='--generic-observer-probe';$probeArgs+='--generic-four-probe'}
if($VerifyGenericSilent){$probeArgs+='--generic-interaction-probe';$probeArgs+='--generic-silent-probe'}
if($SoftwareRendering){$probeArgs+='--generic-software-rendering'}
if(-not $Executable){$Executable=Join-Path $projectRoot 'node_modules\electron\dist\electron.exe';$probeArgs=@(('"'+(Join-Path $projectRoot 'dist\electron\main.cjs')+'"'))+$probeArgs}
$suffix=if($Resume){'resume'}else{'run'}
$probeProcess=Start-Process -FilePath $Executable -ArgumentList $probeArgs -WorkingDirectory $projectRoot -WindowStyle Hidden -RedirectStandardOutput (Join-Path $qaRoot ($suffix+'-stdout.log')) -RedirectStandardError (Join-Path $qaRoot ($suffix+'-stderr.log')) -PassThru
Write-Output ('PID='+$probeProcess.Id+' QA='+$qaRoot)
