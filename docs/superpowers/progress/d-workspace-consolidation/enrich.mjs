import {readFile,writeFile} from 'node:fs/promises';
const base='D:/proj/learning_stack/docs/superpowers/progress',dir=base+'/d-workspace-consolidation';
const data=JSON.parse(await readFile(dir+'/inventory.json','utf8'));
const baseline=JSON.parse(await readFile(base+'/workbench-visual-fix/final-source-hashes.json','utf8'));
data.visualBaseline=baseline.map(row=>{
 const normalizedPath=row.Path.replaceAll('\\','/'),side=normalizedPath.startsWith(data.roots.C+'/')?'C':normalizedPath.startsWith(data.roots.D+'/')?'D':null;
 const path=side?normalizedPath.slice(data.roots[side].length+1):null,entry=data.files.find(f=>f.path===path);
 return {side,path,baselineSha256:row.Hash.toLowerCase(),currentSha256:side==='C'?entry?.cSha256:entry?.dSha256,matches:side==='C'?entry?.cSha256===row.Hash.toLowerCase():entry?.dSha256===row.Hash.toLowerCase()};
});
data.sourceGroups=Object.fromEntries(['src/modules/adaptive/','src/modules/prompts/','src/shared/','src/web/','scripts/','tests/'].map(prefix=>[prefix,{COnly:data.files.filter(f=>f.path.startsWith(prefix)&&f.classification==='C-only').length,CChangedDAtHead:data.files.filter(f=>f.path.startsWith(prefix)&&f.mergeClass==='C-change-D-at-HEAD').length}]));
data.operationalCPathReferences=[];
for(const file of ['workbench-archive/deploy.ps1','workbench-visual-fix/deploy.ps1','workbench-visual-fix/deploy-round2.ps1','workbench-library/restart-live-round5.ps1','workbench-library/restart-live.ps1']){
 const text=await readFile(base+'/'+file,'utf8');
 for(const [index,line] of text.split(/\r?\n/).entries()){
  const paths=line.match(/C:[/\\][^\s"'`<>;]+/g);
  if(paths)data.operationalCPathReferences.push({file:base+'/'+file,line:index+1,paths});
 }
}
await writeFile(dir+'/inventory.json',JSON.stringify(data,null,2));
console.log(JSON.stringify({visualBaseline:data.visualBaseline,sourceGroups:data.sourceGroups,operationalCPathReferences:data.operationalCPathReferences},null,2));
