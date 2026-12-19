import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {buildServer} from '../src/server/app.js';
import type {AIGateway} from '../src/modules/ai/ai-gateway.js';
import {flowInput} from '../tests/prompts/fixtures/prompt-flow-fixtures.js';
const gateway:AIGateway={complete:async(_request,options)=>new Promise<string>((_resolve,reject)=>{
 const startedAt=new Date().toISOString();let count=0;
 const interval=setInterval(()=>{count++;const at=new Date().toISOString();options?.onProgress?.({startedAt,firstByteAt:startedAt,lastDataAt:at,doneAt:null,bytesReceived:count*128,contentCharacters:count*20,reasoningCharacters:count*5,finishReason:null});},250);
 const abort=()=>{clearInterval(interval);reject(new Error('Offline fixture cancelled'));};
 if(options?.signal?.aborted)abort();else options?.signal?.addEventListener('abort',abort,{once:true});
})};
const runtimeRoot=await mkdtemp(join(tmpdir(),'flow-cancellation-ui-'));
const app=await buildServer({catalog:{scan:async()=>({courses:[],warnings:[],scannedAt:new Date().toISOString()}),getCourse:async()=>null,getLegacyAsset:async()=>null},runtimeRoot,webRoot:resolve('dist/web'),promptTrialGateway:gateway,promptTrialModel:'offline-cancellation-fixture',contractGenerator:null,outlineGenerator:null,adaptiveGenerator:null,versionGenerator:null,answerJudge:null});
const started=await app.inject({method:'POST',url:'/api/prompt-workbench/flows',payload:flowInput()});
if(started.statusCode!==202)throw new Error('Offline flow setup failed');
const base=await app.listen({host:'127.0.0.1',port:Number(process.argv[2]??4463)});
console.log(JSON.stringify({label:'Offline cancellation fixture; zero real AI calls',url:base+'/author/prompts?flowId='+started.json().flowId}));
process.on('SIGINT',async()=>{await app.close();process.exit(0);});
