import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
const evidence='D:/proj/learning_stack/docs/superpowers/progress/workbench-library/backend';
async function modify(file,fn){const text=await readFile(join(evidence,'before',file),'utf8'),out=fn(text),dest=join(evidence,'staged',file);await mkdir(join(dest,'..'),{recursive:true});await writeFile(dest,out);}
await modify('src/modules/prompts/prompt-flow-store.ts',text=>{
 text=text.replace('const flowPattern=/^flow-[a-f0-9-]{36}$/;','const flowPattern=/^flow-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;');
 const start=text.indexOf(' async read(id:string)'),end=text.indexOf(' const ids=',start),body=text.slice(start,end).replace('async read(id:string):Promise<FlowRun>','async compact(id:string):Promise<{run:FlowRun;snapshot:FlowSnapshot}>');
 const compact=body+` if(!["queued","running","succeeded","failed","interrupted"].includes(run.status)||!["adaptive-activity","compat-version"].includes(run.flowKind)||run.startNodeId!==s.prepared.input.startNodeId||run.flowKind!==s.prepared.input.flowKind||!Number.isInteger(run.actualAICalls)||run.actualAICalls<0||(run.startedAt!==null&&(typeof run.startedAt!=="string"||!Number.isFinite(Date.parse(run.startedAt)))))recovery("Invalid compact ledger fields");
 const stepIds=new Set(run.steps.map(step=>step.stepId));
 if(stepIds.size!==run.steps.length||run.steps.some(step=>!new RegExp("^"+id+"-step-[0-9]{3}$").test(step.stepId))||run.steps.filter(step=>step.callStarted!==null).length!==run.actualAICalls)recovery("Invalid compact step identity/count");
 return {run,snapshot:s};}
 async listIds():Promise<string[]>{try{return (await readdir(this.root,{withFileTypes:true})).filter(entry=>entry.isDirectory()&&flowPattern.test(entry.name)).map(entry=>entry.name).sort();}catch(e){if((e as NodeJS.ErrnoException).code==="ENOENT")return [];throw e;}}
 async read(id:string):Promise<FlowRun>{const {run}=await this.compact(id);
`;
 return text.slice(0,start)+compact+text.slice(end);
});
await modify('src/modules/prompts/workbench-candidate-store.ts',text=>{
 const method=`
 /** Read-only, fault-isolated scan. Corrupt bytes are never returned as publications. */
 async publicationRecords():Promise<{records:PublishReservation[];issues:Array<{flowId:string|null}>}>{
  let entries:import("node:fs").Dirent[]=[];
  try{entries=await readdir(join(this.root,"reservations"),{withFileTypes:true});}catch(e){if((e as NodeJS.ErrnoException).code!=="ENOENT")throw e;}
  const records:PublishReservation[]=[],issues:Array<{flowId:string|null}>=[];
  for(const file of entries.filter(e=>e.isFile()&&/^[0-9a-f]{64}\\.json$/.test(e.name))){
   const key=file.name.slice(0,-5);let hint:string|null=null;
   try{
    const stored=await optionalFlowJson<{hash:string;data:PublishReservation}>(this.path("reservations",key));
    const data=stored?.data;
    if(/^flow-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(data?.candidate?.flowId??""))hint=data!.candidate.flowId;
    if(!stored||!data||stored.hash!==contentHash(data)||data.keyHash!==key||!hint||!/^[0-9a-f]{64}$/.test(data.candidate.outputHash)||data.candidate.outputHash!==contentHash(data.candidate.activityPayload)||typeof data.title!=="string"||!data.title.trim()||data.title.length>200||typeof data.createdAt!=="string"||!Number.isFinite(Date.parse(data.createdAt))||!/^[a-z0-9][a-z0-9-]{0,127}$/.test(data.courseId)||!/^syl-[a-z0-9]{1,40}$/.test(data.syllabusRevisionId)||!/^act-snap-[a-z0-9]{1,40}$/.test(data.activitySnapshotId)||!["pending","completed"].includes(data.state))throw Error("invalid publication");
    if(data.state==="pending"&&data.result!==null)throw Error("pending result");
    if(data.state==="completed"){
     const result=data.result;
     if(!result||result.courseId!==data.courseId||result.syllabusRevisionId!==data.syllabusRevisionId||result.blueprintId!==data.candidate.context.blueprint.id||result.activitySnapshotId!==data.activitySnapshotId||!/^run-[a-z0-9]{1,40}$/.test(result.runId)||!/^[a-z0-9][a-z0-9-]{0,127}$/.test(result.blueprintId)||result.courseUrl!=="/learn/courses/"+data.courseId||Object.keys(result).sort().join()!=="activitySnapshotId,blueprintId,courseId,courseUrl,runId,syllabusRevisionId")throw Error("invalid publication result");
    }
    records.push(data);
   }catch{issues.push({flowId:hint});}
  }
  return {records,issues};
 }
`;
 return text.slice(0,text.lastIndexOf('}'))+method+text.slice(text.lastIndexOf('}'));
});
await modify('src/server/app.ts',text=>text.replace('import { PromptWorkbenchService }','import { WorkbenchLibraryService } from "../modules/prompts/workbench-library-service.js";\nimport { registerWorkbenchLibraryRoutes } from "../modules/prompts/workbench-library-routes.js";\nimport { PromptWorkbenchService }').replace('    await registerWorkbenchCandidateRoutes(app,candidates);','    await registerWorkbenchCandidateRoutes(app,candidates);\n    await registerWorkbenchLibraryRoutes(app,new WorkbenchLibraryService({runtimeRoot:options.runtimeRoot,candidates:candidates.store}));'));
// Execute the pure TypeScript helper from its staged source so defaults share exactly its guidance.
const helper=await readFile(join(evidence,'staged/src/modules/prompts/activity-checkpoint-guidance.ts'),'utf8');
const {withProgressiveCheckpointGuidance}=await import('data:text/javascript,'+encodeURIComponent(helper.replace(/^import type .*\n/m,'').replace('bundle:PromptBundle):PromptBundle','bundle)').replace('const key=node+\'.system.guidance\',original=texts[key];','const key=node+\'.system.guidance\',original=texts[key];')));
for(const profile of ['accepted','development'])await modify('src/modules/prompts/defaults/'+profile+'.json',text=>JSON.stringify(withProgressiveCheckpointGuidance(JSON.parse(text)),null,2)+'\n');
console.log('Prepared stores, wiring and defaults');
