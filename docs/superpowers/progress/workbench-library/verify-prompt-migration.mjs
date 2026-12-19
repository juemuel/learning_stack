import {readFile,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const root='D:/proj/learning_stack/docs/superpowers/progress/workbench-library';
const before=JSON.parse(await readFile(root+'/prompt-workspace-before.json','utf8'));
const after=JSON.parse(await readFile(root+'/prompt-workspace-after.json','utf8'));
const allowed=new Set(['activity-draft.system.guidance','activity-editor.system.guidance','activity-assessment.system.01.guidance']);
const changes={};
for(const name of ['active','draft']){
 const a=before[name]?.bundle,b=after[name]?.bundle;
 assert.ok(a&&b);
 assert.deepEqual(Object.keys(a.texts).sort(),Object.keys(b.texts).sort());
 for(const field of Object.keys(a).filter(k=>k!=='texts'))assert.deepEqual(b[field],a[field]);
 changes[name]=Object.keys(a.texts).filter(k=>a.texts[k]!==b.texts[k]);
 assert.equal(changes[name].length,3);
 for(const key of changes[name])assert.ok(allowed.has(key));
}
const oldFlow=await fetch('http://127.0.0.1:4450/api/prompt-workbench/flows/flow-d06a3e11-de9f-4fdb-beb7-ddf7469418de').then(r=>{assert.ok(r.ok);return r.json();});
const previousRoot=root.replace('/workbench-library','/workbench-learning-preview')+'/flow-d06a3e11-de9f-4fdb-beb7-ddf7469418de';
const originalRun=JSON.parse(await readFile(previousRoot+'/run.json','utf8'));
assert.equal(oldFlow.promptHash,originalRun.promptHash);
const oldSnapshot=JSON.parse(await readFile(previousRoot+'/snapshot.json','utf8'));
const currentSnapshot=JSON.parse(await readFile('D:/proj/learning_stack/.learning-studio/cfa-adaptive/prompt-workbench/flows/flow-d06a3e11-de9f-4fdb-beb7-ddf7469418de/snapshot.json','utf8'));
assert.deepEqual(currentSnapshot,oldSnapshot);
const report={changes,activeLayout:after.active.bundle.requestLayout??'legacy',draftLayout:after.draft.bundle.requestLayout??'legacy',oldFlowPromptHash:oldFlow.promptHash,oldFlowStatus:oldFlow.status,oldSnapshotHash:createHash('sha256').update(JSON.stringify(oldSnapshot)).digest('hex')};
await writeFile(root+'/prompt-migration-verification.json',JSON.stringify(report,null,2));
console.log(JSON.stringify(report));
