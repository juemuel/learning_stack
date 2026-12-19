import {readFile,writeFile,mkdir,copyFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
const dir='D:/proj/learning_stack/docs/superpowers/progress/d-workspace-consolidation/operations-staging';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const rows=[];
for(const entry of JSON.parse(await readFile(join(dir,'manifest.json'),'utf8'))){
 const candidate=await readFile(join(dir,entry.candidate));
 const after=join(dir,'after',entry.candidate);await mkdir(join(after,'..'),{recursive:true});await copyFile(join(dir,entry.candidate),after);
 let target=null;try{target=await readFile(entry.target);}catch(e){if(e.code!=='ENOENT')throw e;}
 if(target){const before=join(dir,'before',entry.candidate);await mkdir(join(before,'..'),{recursive:true});await writeFile(before,target);}
 rows.push({...entry,beforePresent:target!==null,beforeSha256:target?sha(target):null,candidateSha256:sha(candidate)});
}
await mkdir(join(dir,'before'),{recursive:true});await writeFile(join(dir,'before','targets.json'),JSON.stringify(rows.map(({candidateSha256,...r})=>r),null,2));
await writeFile(join(dir,'snapshot-manifest.json'),JSON.stringify(rows,null,2));
console.log(JSON.stringify(rows,null,2));
