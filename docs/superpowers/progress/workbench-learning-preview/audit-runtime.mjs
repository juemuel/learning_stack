import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { createHash } from 'node:crypto';
const runtime='D:/proj/learning_stack/.learning-studio/cfa-adaptive';
const report='D:/proj/learning_stack/docs/superpowers/progress/workbench-learning-preview';
const mode=process.argv[2]??'baseline';
const roots=['learning','adaptive','syllabus'];
const entries={};
async function visit(path){
 let list;try{list=await readdir(path,{withFileTypes:true});}catch(e){if(e.code==='ENOENT')return;throw e;}
 for(const item of list){const p=join(path,item.name);if(item.isDirectory())await visit(p);else if(item.isFile()){entries[relative(runtime,p).replaceAll('\\','/')]=createHash('sha256').update(await readFile(p)).digest('hex');}}
}
for(const name of roots)await visit(join(runtime,name));
await writeFile(join(report,mode+'-runtime-hashes.json'),JSON.stringify(entries,null,2));
if(mode==='baseline'){console.log(JSON.stringify({mode,files:Object.keys(entries).length}));}
else {
 const before=JSON.parse(await readFile(join(report,'baseline-runtime-hashes.json'),'utf8'));
 const changed=Object.keys(before).filter(k=>entries[k]!==before[k]);
 const added=Object.keys(entries).filter(k=>!Object.hasOwn(before,k));
 await writeFile(join(report,mode+'-runtime-diff.json'),JSON.stringify({changed,added},null,2));
 console.log(JSON.stringify({mode,existingChanged:changed.length,added:added.length,changed}));
}
