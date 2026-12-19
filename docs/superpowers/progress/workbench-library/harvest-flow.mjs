import { mkdir, writeFile, readFile } from 'node:fs/promises';
const id=process.argv[2];
if(!/^flow-[a-f0-9-]{36}$/.test(id??''))throw new Error('flow id required');
const root='D:/proj/learning_stack/docs/superpowers/progress/workbench-library';
const out=root+'/'+id;await mkdir(out,{recursive:true});
async function api(path){const response=await fetch('http://127.0.0.1:4450/api/prompt-workbench'+path);const body=await response.json();if(!response.ok)throw new Error(JSON.stringify(body));return body;}
const run=await api('/flows/'+id);await writeFile(out+'/run.json',JSON.stringify(run,null,2));
const available=run.steps.filter(s=>s.artifactAvailable||s.status==="failed");
await Promise.all(available.map(async s=>{const d=await api('/flows/'+id+'/steps/'+s.stepId);await writeFile(out+'/'+s.templateStepId.replaceAll(':','-')+'.json',JSON.stringify(d,null,2));}));
const snapshot=JSON.parse(await readFile('D:/proj/learning_stack/.learning-studio/cfa-adaptive/prompt-workbench/flows/'+id+'/snapshot.json','utf8'));
await writeFile(out+'/snapshot.json',JSON.stringify(snapshot,null,2));
if(run.status==='succeeded'){const candidate=await api('/flows/'+id+'/candidate');await writeFile(out+'/candidate.json',JSON.stringify(candidate,null,2));}
console.log(JSON.stringify({flowId:id,status:run.status,calls:run.actualAICalls,active:run.steps.find(s=>s.stepId===run.activeStepId)?.templateStepId,elapsedSeconds:run.startedAt?(Date.now()-Date.parse(run.startedAt))/1000:0,error:run.error?.message}));

