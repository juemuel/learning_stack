$ErrorActionPreference='Stop'
$listeners=@(Get-NetTCPConnection -LocalPort 4451 -State Listen)
if($listeners.Count -ne 1){throw 'Expected exactly one isolated4451 listener'}
$isolatedPid=$listeners[0].OwningProcess
$isolatedProcess=Get-CimInstance Win32_Process -Filter ('ProcessId='+$isolatedPid)
if($isolatedProcess.Name -ne 'node.exe' -or $isolatedProcess.CommandLine -notmatch 'start-isolated\.mts'){throw '4451 is not the owned isolated test runner'}
Stop-Process -Id $isolatedPid
[pscustomobject]@{stoppedVerifiedPid=$isolatedPid;port=4451;formal4450Untouched=$true} | ConvertTo-Json


