import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const root='D:/proj/learning_stack',evidence=root+'/docs/superpowers/progress/d-workspace-consolidation';
const stage=evidence+'/operations-staging';
const hash=data=>createHash('sha256').update(data).digest('hex');
async function optional(file){try{return await fs.readFile(file);}catch(error){if(error.code==='ENOENT')return null;throw error;}}
const inputs=[['scripts/start-learning-studio.ps1','scripts/start-learning-studio.ps1'],['AGENTS.md','AGENTS.md'],['tests/scripts/local-workspace-start.test.ts','apps/learning-studio/tests/scripts/local-workspace-start.test.ts']];
const prepared=[];
for(const [candidate,relative] of inputs){
 const target=path.resolve(root,relative);assert.ok(target.toLowerCase().startsWith(path.resolve(root).toLowerCase()+path.sep));
 const before=await optional(target);let after=await fs.readFile(stage+'/'+candidate);
 if(relative==='AGENTS.md'){
  after=Buffer.from(after.toString('utf8').replace(/\nThis file is a candidate for the repository root\.[\s\S]*$/,''));
  if(before)after=Buffer.concat([before,Buffer.from('\n\n'),after]);
 }else assert.equal(before,null,`new target appeared: ${relative}`);
 prepared.push({relative,target,before,after});
}
const readmeRelative='apps/learning-studio/README.md',readmePath=root+'/'+readmeRelative;
const readmeBefore=await fs.readFile(readmePath);
const sourceManifest=JSON.parse(await fs.readFile(evidence+'/source-manifest.json','utf8'));
assert.equal(hash(readmeBefore),sourceManifest.find(item=>item.file==='README.md').afterHash,'README must match reviewed consolidated source');
const localSection=(await fs.readFile(stage+'/README-start.md','utf8')).replace(/\r?\n本段为 README 合入候选[^\r\n]*(?:\r?\n)?$/,'\n');
const firstNewline=readmeBefore.indexOf(10);
const readmeAfter=Buffer.concat([readmeBefore.subarray(0,firstNewline+1),Buffer.from('\n'+localSection+'\n'),readmeBefore.subarray(firstNewline+1)]);
prepared.push({relative:readmeRelative,target:readmePath,before:readmeBefore,after:readmeAfter});
for(const item of prepared){
 const afterPath=evidence+'/operations-after/'+item.relative;
 await fs.mkdir(path.dirname(afterPath),{recursive:true});await fs.writeFile(afterPath,item.after);
 if(item.before){const beforePath=evidence+'/operations-before/'+item.relative;await fs.mkdir(path.dirname(beforePath),{recursive:true});await fs.writeFile(beforePath,item.before);}
}
for(const item of prepared){const current=await optional(item.target);assert.equal(current?hash(current):null,item.before?hash(item.before):null,`concurrent edit: ${item.relative}`);}
if(process.argv.includes('--apply'))for(const item of prepared){
 const current=await optional(item.target);assert.equal(current?hash(current):null,item.before?hash(item.before):null,`concurrent edit before write: ${item.relative}`);
 await fs.mkdir(path.dirname(item.target),{recursive:true});await fs.writeFile(item.target,item.after,{flag:item.before===null?'wx':'w'});
}
const manifest=prepared.map(item=>({file:item.relative,beforeHash:item.before?hash(item.before):null,afterHash:hash(item.after),applied:process.argv.includes('--apply')}));
await fs.writeFile(evidence+'/operations-installed-manifest.json',JSON.stringify(manifest,null,2));
console.log(JSON.stringify(manifest));
