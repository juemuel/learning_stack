import {afterEach,describe,expect,it} from 'vitest';
import {spawnSync} from 'node:child_process';
import {copyFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename,dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const repository=fileURLToPath(new URL('../../../../',import.meta.url));
const launcher=join(repository,'scripts','start-learning-studio.ps1');
const temporary:string[]=[];
const normalized=(path:string)=>path.replaceAll('\\','/').toLowerCase();
afterEach(()=>{
 for(const directory of temporary.splice(0)){
  const resolvedDirectory=resolve(directory),resolvedTemporaryRoot=resolve(tmpdir());
  if(normalized(dirname(resolvedDirectory))!==normalized(resolvedTemporaryRoot)||!basename(resolvedDirectory).startsWith('workspace-launcher-copy-'))throw new Error('Refusing cleanup outside the named temporary fixture directory');
  rmSync(resolvedDirectory,{recursive:true,force:true,maxRetries:10});
 }
});
function invoke(script:string,args:string[]=[]){
 return spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',script,...args],{cwd:tmpdir(),encoding:'utf8',timeout:15000});
}
describe.runIf(process.platform==='win32')('fixed D learning service launcher',()=>{
 it('resolves every source/config/data path from its own location even when caller cwd is OS temp',()=>{
  const result=invoke(launcher,['-CheckOnly']);expect(result.error).toBeUndefined();expect(result.status,result.stderr).toBe(0);
  const paths=JSON.parse(result.stdout.trim());
  expect(normalized(paths.RepositoryRoot)).toBe(normalized(repository).replace(/\/+$/,''));
  for(const [key,suffix] of Object.entries({AppDirectory:'apps/learning-studio',DataDirectory:'data',RuntimeDirectory:'.learning-studio/cfa-adaptive',EnvironmentFile:'apps/learning-studio/.env',PackageFile:'apps/learning-studio/package.json',StartEntry:'apps/learning-studio/scripts/start-cfa-learning.ts',TsxEntry:'apps/learning-studio/node_modules/tsx/dist/cli.mjs',ViteEntry:'apps/learning-studio/node_modules/vite/bin/vite.js',WebDirectory:'apps/learning-studio/dist/web'}))expect(normalized(paths[key])).toBe(normalized(join(repository,suffix)));
  expect(paths.CourseId).toBe('cfa--level-1');expect(paths.Port).toBe(4450);expect(paths.SkipBuild).toBe(false);expect(paths.AiTimeoutMs).toBe(240000);
  expect(Object.keys(paths).sort()).toEqual(['RepositoryRoot','AppDirectory','DataDirectory','RuntimeDirectory','EnvironmentFile','PackageFile','StartEntry','TsxEntry','ViteEntry','WebDirectory','NodeExecutable','CourseId','Port','SkipBuild','AiTimeoutMs'].sort());
 });
 it('CheckOnly accepts explicit options without executing build or source entry',()=>{
  const result=invoke(launcher,['-CheckOnly','-SkipBuild','-Port','4451','-AiTimeoutMs','123456']);expect(result.status,result.stderr).toBe(0);
  expect(JSON.parse(result.stdout.trim())).toMatchObject({Port:4451,SkipBuild:true,AiTimeoutMs:123456});
 });
 it.each(['0','65536'])('rejects invalid port %s at parameter binding before any operation',port=>{
  const result=invoke(launcher,['-CheckOnly','-Port',port]);expect(result.status).not.toBe(0);expect(result.stderr).toMatch(/Port|range|ValidateRange/i);
 });
 it('rejects a copied script outside the fixed repository instead of selecting a historical checkout',()=>{
  const directory=mkdtempSync(join(tmpdir(),'workspace-launcher-copy-'));temporary.push(directory);const copied=join(directory,'start-learning-studio.ps1');copyFileSync(launcher,copied);
  const result=invoke(copied,['-CheckOnly']);expect(result.status).not.toBe(0);expect(result.stderr).toContain('must be installed at D:');
 });
});
