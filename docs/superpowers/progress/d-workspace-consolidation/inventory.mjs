import {readdir,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
const base='D:/proj/learning_stack',c='C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio',d=base+'/apps/learning-studio';
const output=base+'/docs/superpowers/progress/d-workspace-consolidation';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const normalized=bytes=>sha(bytes.toString('utf8').replace(/\r\n/g,'\n'));
const rootFiles=['.gitignore','ARCHITECTURE.md','index.html','package.json','pnpm-lock.yaml','pnpm-workspace.yaml','README.md','tsconfig.json','tsconfig.server.json','vite.config.ts','vitest.config.ts'];
const git=(...args)=>execFileSync('git',['-c','safe.directory='+base,'-c','core.excludesFile=','-C',base,...args],{stdio:['pipe','pipe','pipe'],env:{...process.env,GIT_OPTIONAL_LOCKS:'0'}});
async function inventory(root){
 const files=new Map();
 async function walk(prefix){for(const e of await readdir(join(root,prefix),{withFileTypes:true})){const path=(prefix+'/'+e.name).replace(/^\//,'');if(e.isDirectory())await walk(path);else if(e.isFile()&&!e.name.startsWith('.env'))files.set(path,await readFile(join(root,path)));}}
 for(const sub of ['src','scripts','tests'])await walk(sub);
 for(const file of rootFiles)try{files.set(file,await readFile(join(root,file)));}catch(e){if(e.code!=='ENOENT')throw e;}
 return files;
}
const [cs,ds]=await Promise.all([inventory(c),inventory(d)]);
const head=git('rev-parse','HEAD').toString().trim(),status=git('status','--short','--','apps/learning-studio/src','apps/learning-studio/scripts','apps/learning-studio/tests',...rootFiles.map(f=>'apps/learning-studio/'+f)).toString().trim();
const rows=[];
for(const path of [...new Set([...cs.keys(),...ds.keys()])].sort()){
 const cb=cs.get(path),db=ds.get(path),classification=!db?'C-only':!cb?'D-only':cb.equals(db)?'identical':'both-different';
 const row={path,classification,cSha256:cb?sha(cb):null,dSha256:db?sha(db):null,cBytes:cb?.length??null,dBytes:db?.length??null};
 if(cb&&db)row.sameNormalizedText=normalized(cb)===normalized(db);
 if(classification!=='identical'){
  let hb;try{hb=git('show','HEAD:apps/learning-studio/'+path);}catch{}
  row.headSha256=hb?sha(hb):null;
  row.cMatchesHeadText=hb&&cb?normalized(hb)===normalized(cb):null;
  row.dMatchesHeadText=hb&&db?normalized(hb)===normalized(db):null;
  row.mergeClass=!db?'add-C-feature':!cb?'retain-D-only':row.sameNormalizedText?'line-endings-only':row.dMatchesHeadText?'C-change-D-at-HEAD':row.cMatchesHeadText?'D-change-C-at-HEAD':hb?'both-changed-from-HEAD':'untracked-both-different';
 }
 rows.push(row);
}
const fixedCPaths=[];
for(const [side,files] of [['C',cs],['D',ds]])for(const [path,bytes] of files)for(const [index,line] of bytes.toString('utf8').split(/\r?\n/).entries()){
 const matches=line.match(/C:[/\\][^\s"'`<>]+/g);if(matches)fixedCPaths.push({side,path,line:index+1,paths:matches});
}
const counts=Object.fromEntries(['C-only','D-only','both-different','identical'].map(k=>[k,rows.filter(r=>r.classification===k).length]));
const result={generatedAt:new Date().toISOString(),roots:{C:c,D:d},scope:{directories:['src','scripts','tests'],rootFiles,excluded:['node_modules','dist','.env*','.git','runtime/data directories','.mimosa','.real-acceptance-runtime','.superpowers']},head,status,counts,cFileCount:cs.size,dFileCount:ds.size,normalizedEquivalentDifferences:rows.filter(r=>r.classification==='both-different'&&r.sameNormalizedText).length,mergeClasses:Object.fromEntries([...new Set(rows.map(r=>r.mergeClass).filter(Boolean))].map(k=>[k,rows.filter(r=>r.mergeClass===k).length])),fixedCPaths,files:rows};
await writeFile(output+'/inventory.json',JSON.stringify(result,null,2));
console.log(JSON.stringify({head,status,counts,mergeClasses:result.mergeClasses,fixedCPaths,nonidentical:rows.filter(r=>r.classification!=='identical').map(r=>({path:r.path,classification:r.classification,mergeClass:r.mergeClass}))},null,2));
