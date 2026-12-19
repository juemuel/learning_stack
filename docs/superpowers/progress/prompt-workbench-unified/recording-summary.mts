import {createHash} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
const phase=process.argv[2]??'final';
if(!/^[a-z-]+$/.test(phase))throw new Error('Invalid evidence name');
const recording=await fetch('http://127.0.0.1:4451/api/acceptance/recording').then(r=>r.json()) as any;
const sha=(text:string)=>createHash('sha256').update(text).digest('hex');
const summary={phase,realAI:0,count:recording.count,nodes:recording.nodes,requests:recording.requests.map((r:any,index:number)=>({index,node:recording.nodes[index]??'pending',systemHash:sha(r.system),userHash:sha(r.user),fixtureVariant:r.system.includes('\nUI_COMPARE_V2')}))};
await writeFile(`D:/proj/learning_stack/docs/superpowers/progress/prompt-workbench-unified/recording-${phase}.json`,JSON.stringify(summary,null,2));
console.log(JSON.stringify(summary,null,2));
