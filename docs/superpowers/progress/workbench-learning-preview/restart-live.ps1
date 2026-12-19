$ErrorActionPreference = 'Stop'
$appDirectory = 'C:\Users\juemuel\.codex\worktrees\adaptive-activity\learning_stack\apps\learning-studio'
$evidenceDirectory = 'D:\proj\learning_stack\docs\superpowers\progress\workbench-learning-preview'
$oldProcessIds = @(25220, 18532)
foreach ($oldProcessId in $oldProcessIds) {
  $existingProcess = Get-CimInstance Win32_Process -Filter "ProcessId = $oldProcessId"
  if ($existingProcess) {
    if ($existingProcess.ExecutablePath -ne 'D:\Dev\runtimes\node\current\node.exe' -or $existingProcess.CommandLine -notlike '*scripts/start-cfa-learning.ts*' -or $existingProcess.CommandLine -notlike '* 4450*') {
      throw "Process identity changed: $oldProcessId"
    }
  }
}
$flowRoot = 'D:\proj\learning_stack\.learning-studio\cfa-adaptive\prompt-workbench\flows'
foreach ($flowDirectory in Get-ChildItem -LiteralPath $flowRoot -Directory) {
  $runFile = Join-Path $flowDirectory.FullName 'run.json'
  if (Test-Path -LiteralPath $runFile) {
    $storedRun = Get-Content -LiteralPath $runFile -Raw | ConvertFrom-Json
    if ($storedRun.status -in @('queued','running')) { throw "Flow still running: $($storedRun.flowId)" }
  }
}
foreach ($oldProcessId in $oldProcessIds) { if (Get-Process -Id $oldProcessId -ErrorAction SilentlyContinue) { Stop-Process -Id $oldProcessId -Force } }
$env:LEARNING_STUDIO_AI_TIMEOUT_MS = '240000'
$launchArguments = @('node_modules/tsx/dist/cli.mjs','scripts/start-cfa-learning.ts','D:/proj/learning_stack/data','D:/proj/learning_stack/.learning-studio/cfa-adaptive','cfa--level-1','D:/proj/learning_stack/apps/learning-studio/.env','4450')
$newProcess = Start-Process -FilePath 'D:\Dev\runtimes\node\current\node.exe' -ArgumentList $launchArguments -WorkingDirectory $appDirectory -WindowStyle Hidden -RedirectStandardOutput (Join-Path $evidenceDirectory 'live-stdout.log') -RedirectStandardError (Join-Path $evidenceDirectory 'live-stderr.log') -PassThru
@{ processId=$newProcess.Id; port=4450; source=$appDirectory } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $evidenceDirectory 'live-launch.json')
@{ processId=$newProcess.Id; port=4450 } | ConvertTo-Json
