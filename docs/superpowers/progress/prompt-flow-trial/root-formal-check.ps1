param([string]$Phase='before-publish')
$runtimeRoot='D:/proj/learning_stack/.learning-studio/cfa-adaptive'
$evidenceRoot='D:/proj/learning_stack/docs/superpowers/progress/prompt-flow-trial'
$snapshot=@(Get-ChildItem -LiteralPath $runtimeRoot -File -Recurse | Sort-Object FullName | ForEach-Object { [pscustomobject]@{path=$_.FullName.Substring($runtimeRoot.Length+1).Replace('\','/');sha256=(Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant()} })
$baseline=Get-Content -LiteralPath ($evidenceRoot+'/formal-runtime-before.json') -Raw | ConvertFrom-Json
$original=Get-Content -LiteralPath 'D:/proj/learning_stack/docs/superpowers/progress/prompt-workbench/formal-runtime-before.json' -Raw | ConvertFrom-Json
$indexed=@{};foreach($entry in $snapshot){$indexed[$entry.path]=$entry.sha256}
$changed=@($baseline | Where-Object {$indexed[$_.path] -ne $_.sha256} | ForEach-Object {$_.path})
$originalChanged=@($original | Where-Object {$indexed[$_.path] -ne $_.sha256} | ForEach-Object {$_.path})
$active=@(Get-ChildItem -LiteralPath $runtimeRoot -Filter '*.json' -File -Recurse | Where-Object { $_.FullName -match '[\\/](jobs|trials|flows)[\\/]' } | ForEach-Object {
 try {$record=Get-Content -LiteralPath $_.FullName -Raw | ConvertFrom-Json; $status=if($null -ne $record.trial){$record.trial.status}else{$record.status}; if($status -in @('queued','running','pending','generating')){[pscustomobject]@{path=$_.FullName.Substring($runtimeRoot.Length+1).Replace('\','/');status=$status}}}catch{throw ('Cannot read potential active record: '+$_.Exception.Message)}
})
$config=Invoke-RestMethod -Uri 'http://127.0.0.1:4450/api/prompt-workbench' -TimeoutSec 15
$result=[pscustomobject]@{phase=$Phase;files=$snapshot.Count;baselineFiles=$baseline.Count;baselineChanged=$changed;originalFiles=$original.Count;originalChanged=$originalChanged;active=$active;promptHash=$config.active.bundleHash;draftPresent=($null -ne $config.draft);nodes=$config.nodes.Count}
$snapshot | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath ($evidenceRoot+'/formal-runtime-'+$Phase+'.json') -Encoding utf8
$result | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath ($evidenceRoot+'/formal-check-'+$Phase+'.json') -Encoding utf8
$result | ConvertTo-Json -Depth 6
