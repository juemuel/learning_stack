$ErrorActionPreference='Stop'
$appRoot='C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio'
$evidenceRoot='D:/proj/learning_stack/docs/superpowers/progress/prompt-workbench-unified'
$nodeExecutable='D:/Dev/runtimes/node/current/node.exe'
$cliPath=Join-Path $appRoot 'node_modules/tsx/dist/cli.mjs'
$entryPath=Join-Path $appRoot 'scripts/start-cfa-learning.ts'
foreach($requiredFile in @($nodeExecutable,$cliPath,$entryPath)){if(-not(Test-Path -LiteralPath $requiredFile)){throw ('Missing launch file '+$requiredFile)}}
$listeners=@(Get-NetTCPConnection -LocalPort 4450 -State Listen -ErrorAction SilentlyContinue)
if($listeners.Count -ne 0){throw '4450 already has a listener; do not launch a duplicate service'}
$env:LEARNING_STUDIO_AI_TIMEOUT_MS='360000'
$serviceLauncher=Start-Process -FilePath $nodeExecutable -ArgumentList @($cliPath,$entryPath,'D:/proj/learning_stack/data','D:/proj/learning_stack/.learning-studio/cfa-adaptive','cfa--level-1','D:/proj/learning_stack/apps/learning-studio/.env','4450') -WorkingDirectory $appRoot -WindowStyle Hidden -RedirectStandardOutput (Join-Path $evidenceRoot 'formal-service.log') -RedirectStandardError (Join-Path $evidenceRoot 'formal-service-error.log') -PassThru
[pscustomobject]@{launcherPid=$serviceLauncher.Id;port=4450;healthVerificationRequired=$true}|ConvertTo-Json
