import {readFile,writeFile,mkdir} from 'node:fs/promises';
const base='D:/proj/learning_stack/docs/superpowers/progress/contract-prompt-consistency';
const id=process.argv[2]??JSON.parse(await readFile(base+'/initial-run.json','utf8')).flowId;
const out=base+'/'+id;await mkdir(out,{recursive:true});
const response=await fetch('http://127.0.0.1:4450/api/prompt-workbench/flows/'+id);
const run=await response.json();if(!response.ok)throw new Error(JSON.stringify(run));
await writeFile(out+'/run.json',JSON.stringify(run,null,2));
for(const s of run.steps.filter(s=>s.status==='succeeded'||s.status==='failed')){
 const res=await fetch('http://127.0.0.1:4450/api/prompt-workbench/flows/'+id+'/steps/'+s.stepId);
 const detail=await res.json();if(!res.ok)throw new Error(JSON.stringify(detail));
 await writeFile(out+'/'+s.templateStepId.replaceAll(':','-')+'.json',JSON.stringify(detail,null,2));
}
console.log(JSON.stringify({flowId:id,status:run.status,actualAICalls:run.actualAICalls,error:run.error,steps:run.steps.filter(s=>s.status!=='pending'&&s.status!=='seeded').map(s=>({step:s.templateStepId,status:s.status,seconds:s.durationMilliseconds===null?null:s.durationMilliseconds/1000,issues:s.issues}))}));
