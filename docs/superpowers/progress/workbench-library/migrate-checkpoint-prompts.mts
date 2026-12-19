import {writeFile} from 'node:fs/promises';
import {isDeepStrictEqual} from 'node:util';
import {withProgressiveCheckpointGuidance} from 'file:///C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/src/modules/prompts/activity-checkpoint-guidance.ts';
const root='D:/proj/learning_stack/docs/superpowers/progress/workbench-library';
const base='http://127.0.0.1:4450/api/prompt-workbench';
const operations:unknown[]=[];
async function call(path:string,method='GET',body?:unknown){
 const response=await fetch(base+path,{method,headers:body?{'Content-Type':'application/json'}:{},...(body?{body:JSON.stringify(body)}:{})});
 const data=await response.json();operations.push({path,method,status:response.status,...(response.ok?{active:data.active?.revisionId,draft:data.draft?.revisionId}:{error:data})});
 await writeFile(root+'/prompt-migration-operations.json',JSON.stringify(operations,null,2));
 if(!response.ok)throw new Error('Prompt migration stopped: '+response.status+' '+JSON.stringify(data));return data;
}
function enrich(bundle:any){
 const next=withProgressiveCheckpointGuidance(structuredClone(bundle));
 if(next.baseProfile!==bundle.baseProfile||next.schemaVersion!==bundle.schemaVersion||next.requestLayout!==bundle.requestLayout||Object.keys(next.texts).sort().join('|')!==Object.keys(bundle.texts).sort().join('|'))throw Error('Unexpected bundle structure change');
 for(const key of Object.keys(bundle.texts)){
  if(next.texts[key]!==bundle.texts[key]&&(!key.startsWith('activity-draft.')&&!key.startsWith('activity-editor.')&&!key.startsWith('activity-assessment.')))throw Error('Unexpected unrelated prompt change: '+key);
  if(key.includes('.schema')&&next.texts[key]!==bundle.texts[key])throw Error('Protected schema changed: '+key);
 }
 return next;
}
let ws=await call('');
await writeFile(root+'/prompt-workspace-at-migration.json',JSON.stringify(ws,null,2));
const originalDraft=ws.draft?.bundle?structuredClone(ws.draft.bundle):null;
const originalActiveRevisionId=ws.active.revisionId;
const nextActive=enrich(ws.active.bundle),nextDraft=originalDraft?enrich(originalDraft):null;
if(originalDraft&&originalDraft.baseProfile!==ws.active.bundle.baseProfile)throw Error('Profile differs; do not overwrite draft');
if(process.argv.includes('--check')){
 console.log(JSON.stringify({checkOnly:true,activeParts:Object.keys(nextActive.texts).filter(k=>nextActive.texts[k]!==ws.active.bundle.texts[k]),draftParts:nextDraft?Object.keys(nextDraft.texts).filter(k=>nextDraft.texts[k]!==originalDraft.texts[k]):[],activeLayout:nextActive.requestLayout??'legacy',draftLayout:nextDraft?.requestLayout??'legacy'}));
 process.exit(0);
}
if(!isDeepStrictEqual(nextActive,ws.active.bundle)){
 ws=await call('/draft','PUT',{expectedDraftRevisionId:ws.draft?.revisionId??null,bundle:nextActive});
 ws=await call('/activate','POST',{expectedDraftRevisionId:ws.draft.revisionId,expectedActiveRevisionId:originalActiveRevisionId});
}
if(nextDraft&&!isDeepStrictEqual(nextDraft,ws.draft?.bundle))ws=await call('/draft','PUT',{expectedDraftRevisionId:ws.draft?.revisionId??null,bundle:nextDraft});
await writeFile(root+'/prompt-workspace-after.json',JSON.stringify(ws,null,2));
console.log(JSON.stringify({active:ws.active.bundleHash,draft:ws.draft?.bundleHash,preservedDraft:!!originalDraft,mutations:operations.filter((o:any)=>o.method!=='GET').length}));
