$ErrorActionPreference = 'Stop'
$appDirectory = 'C:\Users\juemuel\.codex\worktrees\adaptive-activity\learning_stack\apps\learning-studio'
$evidenceDirectory = 'D:\proj\learning_stack\docs\superpowers\progress\course-map-style-merge'
$runtimeDirectory = 'D:\proj\learning_stack\.learning-studio\cfa-adaptive'
$oldProcessIds = @(49560, 54300)
foreach ($oldProcessId in $oldProcessIds) {
  $existingProcess = Get-CimInstance Win32_Process -Filter "ProcessId = $oldProcessId"
  if ($existingProcess -and ($existingProcess.ExecutablePath -ne 'D:\Dev\runtimes\node\current\node.exe' -or $existingProcess.CommandLine -notlike '*scripts/start-cfa-learning.ts*' -or $existingProcess.CommandLine -notlike '* 4450*')) {
    throw "Process identity changed: $oldProcessId"
  }
}
$idleRecords = @()
foreach ($flowDirectory in Get-ChildItem -LiteralPath (Join-Path $runtimeDirectory 'prompt-workbench\flows') -Directory) {
  $runFile = Join-Path $flowDirectory.FullName 'run.json'
  if (Test-Path -LiteralPath $runFile) {
    $storedRun = Get-Content -LiteralPath $runFile -Raw | ConvertFrom-Json
    if ($storedRun.status -in @('queued','running')) { throw "Flow still running: $($storedRun.flowId)" }
    $idleRecords += @{kind='flow';id=$storedRun.flowId;status=$storedRun.status}
  }
}
foreach ($jobFile in Get-ChildItem -LiteralPath $runtimeDirectory -Recurse -File -Filter '*.json' | Where-Object { $_.FullName -match '\\jobs\\' }) {
  $storedJob = Get-Content -LiteralPath $jobFile.FullName -Raw | ConvertFrom-Json
  if ($storedJob.status -in @('queued','running')) { throw "AI job still active: $($storedJob.jobId)" }
  $idleRecords += @{kind='job';id=$storedJob.jobId;status=$storedJob.status}
}
$idleRecords | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $evidenceDirectory 'pre-restart-idle.json')
foreach ($oldProcessId in $oldProcessIds) { if (Get-Process -Id $oldProcessId -ErrorAction SilentlyContinue) { Stop-Process -Id $oldProcessId -Force } }
$buildDirectory = 'D:\proj\learning_stack\docs\superpowers\progress\course-map-style-merge\build'
$destinationWebDirectory = Join-Path $appDirectory 'dist\web'
$assetChecks = @()
foreach ($buildFile in Get-ChildItem -LiteralPath $buildDirectory -Recurse -File) {
  $relativeBuildPath = $buildFile.FullName.Substring($buildDirectory.Length + 1)
  $targetBuildPath = [IO.Path]::GetFullPath((Join-Path $destinationWebDirectory $relativeBuildPath))
  if (-not $targetBuildPath.StartsWith($destinationWebDirectory + '\', [StringComparison]::OrdinalIgnoreCase)) { throw 'Asset escaped target' }
  New-Item -ItemType Directory -Path ([IO.Path]::GetDirectoryName($targetBuildPath)) -Force | Out-Null
  Copy-Item -LiteralPath $buildFile.FullName -Destination $targetBuildPath -Force
  $sourceAssetHash = (Get-FileHash -LiteralPath $buildFile.FullName -Algorithm SHA256).Hash
  $targetAssetHash = (Get-FileHash -LiteralPath $targetBuildPath -Algorithm SHA256).Hash
  if ($sourceAssetHash -ne $targetAssetHash) { throw 'Asset hash mismatch' }
  $assetChecks += @{path=$relativeBuildPath;sha256=$targetAssetHash}
}
$assetChecks | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $evidenceDirectory 'deployed-assets.json')
$env:LEARNING_STUDIO_AI_TIMEOUT_MS = '240000'
$launchArguments = @('node_modules/tsx/dist/cli.mjs','scripts/start-cfa-learning.ts','D:/proj/learning_stack/data','D:/proj/learning_stack/.learning-studio/cfa-adaptive','cfa--level-1','D:/proj/learning_stack/apps/learning-studio/.env','4450')
$newProcess = Start-Process -FilePath 'D:\Dev\runtimes\node\current\node.exe' -ArgumentList $launchArguments -WorkingDirectory $appDirectory -WindowStyle Hidden -RedirectStandardOutput (Join-Path $evidenceDirectory 'live-stdout.log') -RedirectStandardError (Join-Path $evidenceDirectory 'live-stderr.log') -PassThru
@{processId=$newProcess.Id;port=4450;source=$appDirectory;timeoutMs=240000} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $evidenceDirectory 'live-launch.json')
@{processId=$newProcess.Id;port=4450} | ConvertTo-Json




