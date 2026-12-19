import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
const [flowId,round]=process.argv.slice(2);
if(!/^flow-[a-f0-9-]{36}$/.test(flowId??'')||!/^round-[123](?:-attempt-[0-9]+)?$/.test(round??''))throw Error('Usage: capture.mjs flow-UUID round-1|round-2|round-3[-attempt-N]');
const root=join('D:/proj/learning_stack/docs/superpowers/progress/prompt-workbench-user-course',round);
await mkdir(root,{recursive:true});
const endpoint='http://127.0.0.1:4450/api/prompt-workbench/flows/'+flowId;
const get=async url=>{const response=await fetch(url);if(!response.ok)throw Error(`${response.status} ${await response.text()}`);return response.json();};
const run=await get(endpoint);
const details=[];
for(const step of run.steps){
 if(step.status==='pending'||step.status==='seeded'||(step.status==='skipped'&&!step.artifactAvailable)){details.push({record:step,absent:true});continue;}
 const detail=await get(endpoint+'/steps/'+step.stepId);details.push(detail);
 await writeFile(join(root,step.templateStepId.replaceAll(':','-')+'.json'),JSON.stringify(detail,null,2));
 if(detail.raw!==null)await writeFile(join(root,step.templateStepId.replaceAll(':','-')+'.raw.txt'),detail.raw);
}
await writeFile(join(root,'run.json'),JSON.stringify(run,null,2));
await writeFile(join(root,'evidence.json'),JSON.stringify({capturedAt:new Date().toISOString(),run,details},null,2));
console.log(JSON.stringify({flowId,status:run.status,calls:run.actualAICalls,seconds:run.durationMilliseconds===null?null:run.durationMilliseconds/1000,version:run.selections.version,slot:run.selections.slot,error:run.error,details:details.length}));
