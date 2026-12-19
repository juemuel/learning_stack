import {readdir,readFile,writeFile} from 'node:fs/promises';
const root='D:/proj/learning_stack/docs/superpowers/progress/prompt-workbench-user-course';
const unique=new Map();
for(const directory of (await readdir(root)).filter(x=>/^round-[123](?:-attempt-\d+)?$/.test(x))){
 const run=JSON.parse(await readFile(`${root}/${directory}/run.json`,'utf8'));
 const old=unique.get(run.flowId);
 if(!old||directory.length<old.directory.length)unique.set(run.flowId,{directory,flowId:run.flowId,startNodeId:run.startNodeId,status:run.status,calls:run.actualAICalls,seconds:run.durationMilliseconds/1000,promptHash:run.promptHash});
}
const runs=[...unique.values()];
const result={capturedAt:new Date().toISOString(),uniqueFlows:runs.length,realAICalls:runs.reduce((total,run)=>total+run.calls,0),fullFlows:runs.filter(r=>r.startNodeId==='course-contract').length,editorOnlyFlows:runs.filter(r=>r.startNodeId==='activity-editor').length,failedFlows:runs.filter(r=>r.status==='failed').length,runs};
await writeFile(`${root}/run-summary.json`,JSON.stringify(result,null,2));
console.log(JSON.stringify({uniqueFlows:result.uniqueFlows,realAICalls:result.realAICalls,fullFlows:result.fullFlows,editorOnlyFlows:result.editorOnlyFlows,failedFlows:result.failedFlows}));
