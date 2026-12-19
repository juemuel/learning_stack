param([Parameter(Mandatory=$true)][ValidatePattern('^[a-f0-9]{8,40}$')][string]$TaskSourceCode)
$ErrorActionPreference='Stop'
$taskEvidence='D:/proj/learning_stack/docs/superpowers/progress/metaphysics-course-integration'
$taskBaseline=Get-Content -LiteralPath "$taskEvidence/before-hashes.json" -Raw | ConvertFrom-Json
$taskSourceDiff=@($taskBaseline.sourceFiles | Where-Object { (Get-FileHash -LiteralPath $_.path -Algorithm SHA256).Hash -ne $_.sha256 })
$taskRuntimeDiff=@($taskBaseline.existingRuntimeFiles | Where-Object { (Get-FileHash -LiteralPath $_.path -Algorithm SHA256).Hash -ne $_.sha256 })
$taskBeforeEvents=[IO.File]::ReadAllBytes("$taskEvidence/before-events.jsonl")
$taskNowEvents=[IO.File]::ReadAllBytes('D:/proj/learning_stack/.learning-studio/cfa-adaptive/authoring/events.jsonl')
$taskPrefix=$taskNowEvents.Length -ge $taskBeforeEvents.Length
if ($taskPrefix -and $taskBeforeEvents.Length -gt 0) {
  $taskPrefix=[Convert]::ToBase64String([byte[]]$taskNowEvents[0..($taskBeforeEvents.Length-1)]) -eq [Convert]::ToBase64String($taskBeforeEvents)
}
$taskReport=[ordered]@{sourceFilesChecked=@($taskBaseline.sourceFiles).Count;sourceChanged=$taskSourceDiff.Count;existingRuntimeFilesChecked=@($taskBaseline.existingRuntimeFiles).Count;existingRuntimeChanged=$taskRuntimeDiff.Count;eventsPrefixPreserved=$taskPrefix;sourceCode=$TaskSourceCode;capturedAt=(Get-Date).ToString('o')}
$taskReport | ConvertTo-Json | Set-Content -LiteralPath "$taskEvidence/final-preservation.json" -Encoding utf8
$taskReport | ConvertTo-Json
if ($taskSourceDiff.Count -or $taskRuntimeDiff.Count -or -not $taskPrefix) { throw 'Preservation verification failed' }
