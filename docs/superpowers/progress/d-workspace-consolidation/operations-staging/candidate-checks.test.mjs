import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
const candidate='D:/proj/learning_stack/docs/superpowers/progress/d-workspace-consolidation/operations-staging/scripts/start-learning-studio.ps1';
function execute(args){return spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass',...args],{cwd:tmpdir(),encoding:'utf8',timeout:15000});}
test('candidate PowerShell parses without executing any statement',{skip:process.platform!=='win32'},()=>{
 const quoted=candidate.replaceAll("'","''");
 const command=`$taskTokens=$null; $taskErrors=$null; [void][System.Management.Automation.Language.Parser]::ParseFile('${quoted}',[ref]$taskTokens,[ref]$taskErrors); if($taskErrors.Count -gt 0){$taskErrors | ForEach-Object {$_.Message}; exit 1}; Write-Output 'syntax-ok'`;
 const result=execute(['-Command',command]);assert.equal(result.status,0,result.stderr);assert.match(result.stdout,/syntax-ok/);
});
test('staged/copy script refuses its noncanonical repository before environment or source loading',{skip:process.platform!=='win32'},()=>{
 const result=execute(['-File',candidate,'-CheckOnly']);assert.notEqual(result.status,0);assert.match(result.stderr,/must be installed at D:/);
});
for(const port of ['0','65536'])test('candidate rejects port '+port+' before running the script',{skip:process.platform!=='win32'},()=>{
 const result=execute(['-File',candidate,'-CheckOnly','-Port',port]);assert.notEqual(result.status,0);assert.match(result.stderr,/Port|range|ValidateRange/i);
});
