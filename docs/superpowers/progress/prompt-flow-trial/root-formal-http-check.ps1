param([string]$Phase='after-publish')
$evidenceRoot='D:/proj/learning_stack/docs/superpowers/progress/prompt-flow-trial'
$baseline=Get-Content -LiteralPath 'D:/proj/learning_stack/docs/superpowers/progress/prompt-workbench/formal-http-before.json' -Raw | ConvertFrom-Json
$results=@{}
foreach($endpoint in $baseline.PSObject.Properties.Name){
 $response=Invoke-WebRequest -Uri ('http://127.0.0.1:4450'+$endpoint) -UseBasicParsing -TimeoutSec 15
 $bytes=[Text.Encoding]::UTF8.GetBytes($response.Content)
 $algorithm=[Security.Cryptography.SHA256]::Create()
 try{$hash=([BitConverter]::ToString($algorithm.ComputeHash($bytes))).Replace('-','').ToLowerInvariant()}finally{$algorithm.Dispose()}
 $results[$endpoint]=[pscustomobject]@{status=[int]$response.StatusCode;responseHash=$hash;matchesBaseline=($hash -eq $baseline.$endpoint.responseHash)}
}
$results | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath ($evidenceRoot+'/formal-http-'+$Phase+'.json') -Encoding utf8
$results | ConvertTo-Json -Depth 5
