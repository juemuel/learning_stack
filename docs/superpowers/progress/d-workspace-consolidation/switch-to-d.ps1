$ErrorActionPreference = 'Stop'
$evidenceDirectory = 'D:\proj\learning_stack\docs\superpowers\progress\d-workspace-consolidation'
$runtimeDirectory = 'D:\proj\learning_stack\.learning-studio\cfa-adaptive'
$oldProcessIds = @(47220, 59500)
$expectedCommands = @{
  47220 = '"D:\Dev\runtimes\node\current\node.exe" node_modules/tsx/dist/cli.mjs scripts/start-cfa-learning.ts D:/proj/learning_stack/data D:/proj/learning_stack/.learning-studio/cfa-adaptive cfa--level-1 D:/proj/learning_stack/apps/learning-studio/.env 4450'
  59500 = 'D:\Dev\runtimes\node\current\node.exe --require D:\proj\learning_stack\apps\learning-studio\node_modules\.pnpm\tsx@4.23.13\node_modules\tsx\dist\preflight.cjs --import file:///D:/proj/learning_stack/apps/learning-studio/node_modules/.pnpm/tsx@4.23.13/node_modules/tsx/dist/loader.mjs scripts/start-cfa-learning.ts D:/proj/learning_stack/data D:/proj/learning_stack/.learning-studio/cfa-adaptive cfa--level-1 D:/proj/learning_stack/apps/learning-studio/.env 4450'
}
$verifiedProcesses = @()
foreach ($oldProcessId in $oldProcessIds) {
  $existing = Get-CimInstance Win32_Process -Filter "ProcessId = $oldProcessId"
  if (-not $existing -or $existing.ExecutablePath -ne 'D:\Dev\runtimes\node\current\node.exe' -or $existing.CommandLine -cne $expectedCommands[$oldProcessId] -or ($oldProcessId -eq 59500 -and $existing.ParentProcessId -ne 47220)) { throw "Process identity changed: $oldProcessId" }
  $verifiedProcesses += $existing | Select-Object ProcessId,ParentProcessId,ExecutablePath,CommandLine
}
$verifiedProcesses | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $evidenceDirectory 'old-process-identity.json')
$idleRecords = @()
foreach ($flowDirectory in Get-ChildItem -LiteralPath (Join-Path $runtimeDirectory 'prompt-workbench\flows') -Directory) {
  $runFile = Join-Path $flowDirectory.FullName 'run.json'
  if (Test-Path -LiteralPath $runFile) {
    $storedRun = Get-Content -LiteralPath $runFile -Raw | ConvertFrom-Json
    if ($storedRun.status -in @('queued','running')) { throw "Flow active: $($storedRun.flowId)" }
    $idleRecords += @{kind='flow';id=$storedRun.flowId;status=$storedRun.status}
  }
}
foreach ($jobFile in Get-ChildItem -LiteralPath $runtimeDirectory -Recurse -File -Filter '*.json' | Where-Object { $_.FullName -match '\\jobs\\' }) {
  $storedJob = Get-Content -LiteralPath $jobFile.FullName -Raw | ConvertFrom-Json
  if ($storedJob.status -in @('queued','running')) { throw "AI job active: $($storedJob.jobId)" }
  $idleRecords += @{kind='job';id=$storedJob.jobId;status=$storedJob.status}
}
$idleRecords | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $evidenceDirectory 'pre-restart-idle.json')
foreach ($oldProcessId in $oldProcessIds) {
  $existing = Get-CimInstance Win32_Process -Filter "ProcessId = $oldProcessId"
  if ($existing -and $existing.CommandLine -cne $expectedCommands[$oldProcessId]) { throw "Process identity changed before stop: $oldProcessId" }
  if ($existing) { Stop-Process -Id $oldProcessId -Force }
}
$launchArguments = @('-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File','D:\proj\learning_stack\scripts\start-learning-studio.ps1','-SkipBuild')
$newProcess = Start-Process -FilePath 'powershell.exe' -ArgumentList $launchArguments -WorkingDirectory 'D:\proj\learning_stack' -WindowStyle Hidden -RedirectStandardOutput (Join-Path $evidenceDirectory 'live-stdout.log') -RedirectStandardError (Join-Path $evidenceDirectory 'live-stderr.log') -PassThru
@{launcherProcessId=$newProcess.Id;port=4450;source='D:\proj\learning_stack';entry='D:\proj\learning_stack\scripts\start-learning-studio.ps1'} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $evidenceDirectory 'live-launch.json')
