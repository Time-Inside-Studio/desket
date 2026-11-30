param([Parameter(Mandatory=$true)][string]$RunId,[string]$Executable)
$ErrorActionPreference='Stop'
if($RunId -notmatch '^[a-zA-Z0-9-]+$'){throw 'Invalid run ID'}
$projectRoot=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$qaRoot=Join-Path $projectRoot ('qa\appearance-production-'+$RunId)
if(Test-Path -LiteralPath $qaRoot){throw 'Use a new run ID'}
New-Item -ItemType Directory -Path (Join-Path $qaRoot 'fixtures') -Force | Out-Null
$packFolder=Join-Path (Split-Path $projectRoot -Parent) '角色包'
Copy-Item -LiteralPath (Join-Path $packFolder '示例角色B-1.2.0') -Destination (Join-Path $qaRoot 'fixtures\tojiro') -Recurse
Copy-Item -LiteralPath (Join-Path $packFolder '示例角色C-1.1.0') -Destination (Join-Path $qaRoot 'fixtures\kumade') -Recurse
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
$probeArgs=@('--smoke-test','--appearance-adaptation-probe',('"--qa-dir='+$qaRoot+'"'),('"--profile-root='+$qaRoot+'\launch-profile"'))
if(-not $Executable){$Executable=Join-Path $projectRoot 'node_modules\electron\dist\electron.exe';$probeArgs=@(('"'+(Join-Path $projectRoot 'dist\electron\main.cjs')+'"'))+$probeArgs}
$probeProcess=Start-Process -FilePath $Executable -ArgumentList $probeArgs -WorkingDirectory $projectRoot -WindowStyle Hidden -RedirectStandardOutput (Join-Path $qaRoot 'stdout.log') -RedirectStandardError (Join-Path $qaRoot 'stderr.log') -PassThru
Write-Output ('PID='+$probeProcess.Id+' QA='+$qaRoot)
