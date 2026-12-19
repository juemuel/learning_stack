import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const evidence='D:/proj/learning_stack/docs/superpowers/progress/d-workspace-consolidation';
const inventory=JSON.parse(await fs.readFile(`${evidence}/inventory.json`,'utf8'));
const cRoot=inventory.roots.C,dRoot=inventory.roots.D;
const hash=data=>createHash('sha256').update(data).digest('hex');
async function optional(file){try{return await fs.readFile(file);}catch(error){if(error.code==='ENOENT')return null;throw error;}}
function scoped(root,relative){const target=path.resolve(root,relative);assert.ok(target.toLowerCase().startsWith(path.resolve(root).toLowerCase()+path.sep));return target;}
const currentPaths=[];
async function enumerate(dir){for(const entry of await fs.readdir(scoped(dRoot,dir),{withFileTypes:true})){const relative=dir+'/'+entry.name;if(entry.isDirectory())await enumerate(relative);else if(entry.isFile())currentPaths.push(relative);}}
for(const dir of inventory.scope.directories)await enumerate(dir);
for(const file of inventory.scope.rootFiles)if(await optional(scoped(dRoot,file)))currentPaths.push(file);
assert.deepEqual(currentPaths.sort(),inventory.files.filter(file=>file.dSha256).map(file=>file.path).sort(),'D file set changed; rebuild inventory');
const prepared=[];
for(const file of inventory.files){
 const c=await optional(scoped(cRoot,file.path)),d=await optional(scoped(dRoot,file.path));
 assert.equal(c?hash(c):null,file.cSha256??null,`C changed: ${file.path}`);
 assert.equal(d?hash(d):null,file.dSha256??null,`D changed: ${file.path}`);
 let result,choice;
 if(file.mergeClass==='both-changed-from-HEAD'){result=await fs.readFile(scoped(`${evidence}/ui-staging`,file.path));choice='merged-D-user-and-C-features';}
 else if(!c||file.sameNormalizedText||file.classification==='identical'){result=d;choice='retain-D';}
 else {assert.ok(['add-C-feature','C-change-D-at-HEAD'].includes(file.mergeClass),`unexpected class ${file.mergeClass}`);result=c;choice='C-mature-feature';}
 assert.ok(result);
 prepared.push({file:file.path,before:d,after:result,choice});
}
// All source CAS checks finish before any product write. Preserve complete original D scope.
for(const item of prepared){
 if(item.before){const target=scoped(`${evidence}/before`,item.file);await fs.mkdir(path.dirname(target),{recursive:true});await fs.writeFile(target,item.before);}
 const target=scoped(`${evidence}/staging`,item.file);await fs.mkdir(path.dirname(target),{recursive:true});await fs.writeFile(target,item.after);
}
const manifest=prepared.map(item=>({file:item.file,beforeHash:item.before?hash(item.before):null,afterHash:hash(item.after),choice:item.choice,changed:!item.before||!item.before.equals(item.after)}));
await fs.writeFile(`${evidence}/source-manifest.json`,JSON.stringify(manifest,null,2));
if(process.argv.includes('--apply')){
 for(const item of prepared){const current=await optional(scoped(dRoot,item.file));assert.equal(current?hash(current):null,item.before?hash(item.before):null,`D concurrent edit: ${item.file}`);}
 for(const item of prepared.filter(item=>!item.before||!item.before.equals(item.after))){
  const target=scoped(dRoot,item.file),current=await optional(target);
  assert.equal(current?hash(current):null,item.before?hash(item.before):null,`D concurrent edit before write: ${item.file}`);
  await fs.mkdir(path.dirname(target),{recursive:true});await fs.writeFile(target,item.after,{flag:item.before===null?'wx':'w'});
 }
}
console.log(JSON.stringify({files:prepared.length,changed:manifest.filter(item=>item.changed).length,added:manifest.filter(item=>item.beforeHash===null).length,preserved:manifest.filter(item=>!item.changed).length,applied:process.argv.includes('--apply')}));
