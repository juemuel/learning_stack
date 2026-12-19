$ErrorActionPreference='Stop'
$appRoot='C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio'
$webSource='D:/proj/learning_stack/docs/superpowers/progress/prompt-flow-trial/isolated-web'
$serverSource=Join-Path $appRoot '.superpowers/prompt-flow-trial/isolated-server'
$webTarget=Join-Path $appRoot 'dist/web'
$serverTarget=Join-Path $appRoot 'dist/server'
$runtimeRoot='D:/proj/learning_stack/.learning-studio/cfa-adaptive'
foreach($verifiedPath in @($appRoot,$webSource,$serverSource,$webTarget,$serverTarget)){if(-not(Test-Path -LiteralPath $verifiedPath)){throw ('Missing verified directory '+$verifiedPath)}}
$webHtml=Get-Content -LiteralPath (Join-Path $webSource 'index.html') -Raw
foreach($match in [regex]::Matches($webHtml,'/assets/[^"''\s]+')){if(-not(Test-Path -LiteralPath (Join-Path $webSource $match.Value.TrimStart('/')))){throw 'Isolated HTML references missing asset'}}
if(-not(Test-Path -LiteralPath (Join-Path $serverSource 'modules/prompts/defaults/flow-transfers.json'))){throw 'Matching compiled server default JSON missing'}
$activeRecords=@(Get-ChildItem -LiteralPath $runtimeRoot -Filter '*.json' -File -Recurse | Where-Object {$_.FullName -match '[\\/](jobs|trials|flows)[\\/]'} | ForEach-Object {$record=Get-Content -LiteralPath $_.FullName -Raw | ConvertFrom-Json;$state=if($null -ne $record.trial){$record.trial.status}else{$record.status};if($state -in @('queued','running','pending','generating')){$_.FullName}})
if($activeRecords.Count -gt 0){throw 'Active user generation exists; wait for terminal state before publication'}
$listeners=@(Get-NetTCPConnection -LocalPort 4450 -State Listen)
if($listeners.Count -ne 1){throw 'Expected exactly one4450 listener'}
$servicePid=$listeners[0].OwningProcess
$serviceProcess=Get-CimInstance Win32_Process -Filter ('ProcessId='+$servicePid)
if($serviceProcess.Name -ne 'node.exe' -or $serviceProcess.CommandLine -notmatch 'scripts[/\\]start-cfa-learning\.ts' -or $serviceProcess.CommandLine -notmatch 'cfa-adaptive' -or $serviceProcess.CommandLine -notmatch '\s4450(\s|$)'){throw '4450 listener is not the verified original learning service'}
Stop-Process -Id $servicePid
Copy-Item -LiteralPath (Join-Path $webSource 'index.html') -Destination (Join-Path $webTarget 'index.html') -Force
foreach($asset in Get-ChildItem -LiteralPath (Join-Path $webSource 'assets') -File){Copy-Item -LiteralPath $asset.FullName -Destination (Join-Path $webTarget ('assets/'+$asset.Name)) -Force}
$resolvedServerSource=[IO.Path]::GetFullPath($serverSource)
$resolvedServerTarget=[IO.Path]::GetFullPath($serverTarget)
$serverFiles=@(Get-ChildItem -LiteralPath $resolvedServerSource -File -Recurse)
foreach($file in $serverFiles){$relative=$file.FullName.Substring($resolvedServerSource.Length+1);$destination=[IO.Path]::GetFullPath((Join-Path $resolvedServerTarget $relative));if(-not $destination.StartsWith($resolvedServerTarget+[IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)){throw 'Compiled target escaped intended dist/server'};New-Item -ItemType Directory -Path ([IO.Path]::GetDirectoryName($destination)) -Force | Out-Null;Copy-Item -LiteralPath $file.FullName -Destination $destination -Force}
[pscustomobject]@{stoppedVerifiedPid=$servicePid;webAssetsMerged=@(Get-ChildItem -LiteralPath (Join-Path $webSource 'assets') -File).Count;serverFilesMerged=$serverFiles.Count;oldAssetsPreserved=$true;restartRequired=$true} | ConvertTo-Json
