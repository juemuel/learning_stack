import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
test('fixed D launcher CheckOnly resolves D paths from an arbitrary temporary cwd',{skip:process.platform!=='win32'},()=>{
 const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File','D:/proj/learning_stack/scripts/start-learning-studio.ps1','-CheckOnly'],{cwd:tmpdir(),encoding:'utf8'});
 assert.equal(result.status,0,'launcher CheckOnly must succeed; stdout='+result.stdout+' stderr='+result.stderr);
 const paths=JSON.parse(result.stdout.trim());assert.equal(paths.RepositoryRoot.toLowerCase().replaceAll('\\','/'),'d:/proj/learning_stack');
});
