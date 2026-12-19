param([switch]$Apply, [ValidateSet('run-0173ede5f8d04036','run-1eb7452d9fb94884','run-bed39c17721b468f')][string]$TaskRunId='run-0173ede5f8d04036')
$ErrorActionPreference = 'Stop'
$taskRoot = [IO.Path]::GetFullPath('D:/proj/learning_stack/.learning-studio/cfa-adaptive').TrimEnd('\')
$taskSource = [IO.Path]::GetFullPath("$taskRoot/adaptive/chinese-metaphysics/syl-850eb684b4c04cf3/v2/$TaskRunId").TrimEnd('\')
$taskTarget = [IO.Path]::GetFullPath("$taskRoot/quarantine/quality-rejected/chinese-metaphysics/$TaskRunId").TrimEnd('\')
foreach ($taskPath in @($taskSource,$taskTarget)) {
  if (-not $taskPath.StartsWith($taskRoot + '\',[StringComparison]::OrdinalIgnoreCase)) { throw 'Path escapes intended runtime' }
  $taskAncestor = $taskPath
  while ($taskAncestor) {
    if ((Test-Path -LiteralPath $taskAncestor) -and ((Get-Item -LiteralPath $taskAncestor).Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Reparse-point path rejected' }
    $taskAncestor = [IO.Path]::GetDirectoryName($taskAncestor)
  }
}
if (-not (Test-Path -LiteralPath $taskSource -PathType Container)) { throw 'Source run missing' }
if (@(Get-ChildItem -LiteralPath ([IO.Path]::GetDirectoryName($taskSource)) -Directory -Filter 'run-*').Count -ne 1) { throw 'Expected exactly one active-base run' }
if (Test-Path -LiteralPath $taskTarget) { throw 'Archive target already exists; no overwrite permitted' }
if (Get-NetTCPConnection -LocalPort 4450 -State Listen -ErrorAction SilentlyContinue) { throw 'Stop verified 4450 service before preflight' }
$taskRun = Get-Content -LiteralPath "$taskSource/run.json" -Raw | ConvertFrom-Json
$taskSession = Get-Content -LiteralPath "$taskSource/session.json" -Raw | ConvertFrom-Json
if ($taskRun.runId -ne $TaskRunId -or $taskRun.courseId -ne 'chinese-metaphysics' -or $taskRun.blueprintId -ne 'v2' -or $taskRun.syllabusRevisionId -ne 'syl-850eb684b4c04cf3' -or $taskRun.sessionId -ne $taskSession.sessionId -or $taskSession.runId -ne $taskRun.runId) { throw 'Run identity mismatch' }
if ($taskRun.state -notin @('pending','active') -or $taskRun.completionArchiveId -or $taskSession.startedAt -or $taskSession.endedAt -or $taskSession.lastActivityId -or @($taskSession.attempts).Count -or @($taskSession.activityProgress).Count) { throw 'Run has learning facts or unsafe state' }
$taskEntries = @(Get-ChildItem -LiteralPath $taskSource -Recurse -Force)
if ($taskEntries | Where-Object { $_.Attributes -band [IO.FileAttributes]::ReparsePoint }) { throw 'Reparse-point content rejected' }
if ($taskEntries | Where-Object { $_.FullName -match '\\(evidence|intents|archives)\\' -and -not $_.PSIsContainer }) { throw 'Evidence, intent or completion files present' }
foreach ($taskFile in @(Get-ChildItem -LiteralPath $taskRoot -Recurse -File -Filter '*.json')) {
  if ($taskFile.FullName -like '*\jobs\*') {
    $taskJob = Get-Content -LiteralPath $taskFile.FullName -Raw | ConvertFrom-Json
    if ($taskJob.status -in @('queued','running','recovery-required')) { throw 'Nonterminal adaptive job exists' }
  }
  if ($taskFile.FullName.StartsWith($taskSource + '\') -or $taskFile.FullName.StartsWith($taskRoot + '\adaptive-diagnostics\') -or $taskFile.FullName.StartsWith($taskRoot + '\quarantine\')) { continue }
  $taskOutside = [IO.File]::ReadAllText($taskFile.FullName)
  foreach ($taskId in @($taskRun.runId,$taskRun.sessionId) + @($taskRun.activityRefs.activitySnapshotId)) {
    if ($taskOutside.Contains($taskId)) { throw "External reference prevents archival: $($taskFile.FullName)" }
  }
}
$taskProgress = Get-Content -LiteralPath "$taskRoot/learning/progress/chinese-metaphysics.json" -Raw | ConvertFrom-Json
if ($taskProgress.syllabusRevisionId -ne $taskRun.syllabusRevisionId -or @($taskProgress.completedBlueprintIds).Count -ne 1 -or $taskProgress.completedBlueprintIds[0] -ne 'v1') { throw 'Unexpected version progress' }
$taskBefore = @($taskEntries | Where-Object { -not $_.PSIsContainer } | Sort-Object FullName | ForEach-Object { [ordered]@{path=$_.FullName.Substring($taskSource.Length+1);sha256=(Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash} })
$taskAudit = [ordered]@{reason='Independent review rejected teaching quality; no learner facts';source=$taskSource;target=$taskTarget;runId=$taskRun.runId;sessionId=$taskRun.sessionId;oldPlanId=$taskRun.planId;oldActivityRefs=$taskRun.activityRefs;beforeFiles=$taskBefore;preflightPassed=$true;applied=$false;checkedAt=(Get-Date).ToString('o')}
if ($Apply) {
  New-Item -ItemType Directory -Path ([IO.Path]::GetDirectoryName($taskTarget)) -Force | Out-Null
  Move-Item -LiteralPath $taskSource -Destination $taskTarget
  $taskAfter = @(Get-ChildItem -LiteralPath $taskTarget -Recurse -File | Sort-Object FullName | ForEach-Object { [ordered]@{path=$_.FullName.Substring($taskTarget.Length+1);sha256=(Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash} })
  if (($taskBefore | ConvertTo-Json -Depth 6 -Compress) -ne ($taskAfter | ConvertTo-Json -Depth 6 -Compress)) { throw 'Archived bytes differ; stop and investigate without overwriting' }
  $taskAudit.applied=$true
  $taskAudit['afterFiles']=$taskAfter
  $taskAudit['allArchivedFilesUnchanged']=$true
}
$taskAudit | ConvertTo-Json -Depth 8
