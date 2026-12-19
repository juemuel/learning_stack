param([Parameter(Mandatory=$true)][string]$WebSource)
$ErrorActionPreference='Stop'
$taskApp='C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio'
$taskRuntime='D:/proj/learning_stack/.learning-studio/cfa-adaptive'
$taskTarget=Join-Path $taskApp 'dist/web'
$taskEvidence='D:/proj/learning_stack/docs/superpowers/progress/prompt-workbench-user-course'
$resolvedSource=(Resolve-Path -LiteralPath $WebSource).Path
$resolvedEvidence=(Resolve-Path -LiteralPath $taskEvidence).Path
if(-not($resolvedSource.StartsWith($resolvedEvidence+[System.IO.Path]::DirectorySeparatorChar,[System.StringComparison]::OrdinalIgnoreCase))){throw 'Web build must come from this task evidence directory'}
$taskHtml=Get-Content -LiteralPath (Join-Path $resolvedSource 'index.html') -Raw
foreach($assetRef in [regex]::Matches($taskHtml,'/assets/[^"''\s]+')){if(-not(Test-Path -LiteralPath (Join-Path $resolvedSource $assetRef.Value.TrimStart('/')))){throw 'Build references missing asset'}}
$pendingRecords=@(Get-ChildItem -LiteralPath $taskRuntime -Filter '*.json' -File -Recurse | Where-Object {$_.FullName -match '[\\/](jobs|trials|flows)[\\/]'} | ForEach-Object {$taskRecord=Get-Content -LiteralPath $_.FullName -Raw | ConvertFrom-Json; $taskState=if($null -ne $taskRecord.trial){$taskRecord.trial.status}else{$taskRecord.status};if($taskState -in @('queued','running','pending','generating')){$_.FullName}})
if($pendingRecords.Count -gt 0){throw 'Generation is active; wait before updating service'}
$taskListeners=@(Get-NetTCPConnection -LocalPort 4450 -State Listen)
if($taskListeners.Count -ne 1){throw 'Expected one listener on4450'}
$taskPid=$taskListeners[0].OwningProcess
$taskProcess=Get-CimInstance Win32_Process -Filter ('ProcessId='+$taskPid)
if($taskProcess.Name -ne 'node.exe' -or $taskProcess.CommandLine -notmatch 'scripts[/\\]start-cfa-learning\.ts' -or $taskProcess.CommandLine -notmatch 'cfa-adaptive' -or $taskProcess.CommandLine -notmatch '\s4450(\s|$)'){throw 'Service identity mismatch'}
Stop-Process -Id $taskPid
Copy-Item -LiteralPath (Join-Path $resolvedSource 'index.html') -Destination (Join-Path $taskTarget 'index.html') -Force
foreach($taskAsset in Get-ChildItem -LiteralPath (Join-Path $resolvedSource 'assets') -File){Copy-Item -LiteralPath $taskAsset.FullName -Destination (Join-Path $taskTarget ('assets/'+$taskAsset.Name)) -Force}
$taskNode='D:/Dev/runtimes/node/current/node.exe'
$taskCli=Join-Path $taskApp 'node_modules/tsx/dist/cli.mjs'
$taskEntry=Join-Path $taskApp 'scripts/start-cfa-learning.ts'
$env:LEARNING_STUDIO_AI_TIMEOUT_MS='360000'
$taskLaunch=Start-Process -FilePath $taskNode -ArgumentList @($taskCli,$taskEntry,'D:/proj/learning_stack/data',$taskRuntime,'cfa--level-1','D:/proj/learning_stack/apps/learning-studio/.env','4450') -WorkingDirectory $taskApp -WindowStyle Hidden -RedirectStandardOutput (Join-Path $taskEvidence 'service.log') -RedirectStandardError (Join-Path $taskEvidence 'service-error.log') -PassThru
[pscustomobject]@{stoppedVerifiedPid=$taskPid;launcherPid=$taskLaunch.Id;oldAssetsPreserved=$true;webSource=$resolvedSource;healthVerificationRequired=$true}|ConvertTo-Json
