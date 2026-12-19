import http from 'node:http';
import https from 'node:https';
import {readFile} from 'node:fs/promises';
import {dirname,resolve as resolvePath} from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadDotEnvFile} from '../src/server/config.js';
import {aiGatewayConfigFromEnv,resolvePublicEndpoint} from '../src/modules/ai/ai-gateway.js';

// Bounded probe: no learner content, credentials or provider URL are printed.
const repoRoot=resolvePath(dirname(fileURLToPath(import.meta.url)),'../..');
loadDotEnvFile(resolvePath(repoRoot,'apps/learning-studio/.env'));
const config=aiGatewayConfigFromEnv(process.env);
if(!config)throw new Error('AI provider is not configured');
try {
 const {url:base,addresses}=await resolvePublicEndpoint(config.baseUrl);
 const url=new URL(base.href);
 if(!url.pathname.replace(/\/+$/,'').endsWith('/chat/completions'))url.pathname=url.pathname.replace(/\/+$/,'')+'/chat/completions';
 let messages:Array<{role:string;content:string}>=[{role:'user',content:'Reply with exactly OK.'}];
 if(process.argv[2]){
  const path=resolvePath(process.argv[2]);
  if(!path.toLowerCase().startsWith(resolvePath(repoRoot,'.learning-studio').toLowerCase()+'\\'))throw new Error('Probe input must be a workspace flow record');
  const detail=JSON.parse(await readFile(path,'utf8'));
  if(typeof detail.request?.system!=='string'||typeof detail.request?.user!=='string')throw new Error('Flow record has no request');
  messages=[{role:'system',content:detail.request.system},{role:'user',content:detail.request.user}];
 }
 const body=JSON.stringify({model:config.model,messages,stream:true,max_tokens:process.argv[2]?256:32,...(config.apiKeyHeader==='api-key'?{chat_template_kwargs:{enable_thinking:false}}:{})});
 const headers:Record<string,string>={'Content-Type':'application/json',Host:url.host};
 if(config.apiKey)headers[config.apiKeyHeader==='api-key'?'api-key':'Authorization']=config.apiKeyHeader==='api-key'?config.apiKey:'Bearer '+config.apiKey;
 const began=Date.now();
 let firstByteMs:number|null=null,doneMs:number|null=null,bytes=0,contentCharacters=0,reasoningCharacters=0,events=0,pending='',finishReason:string|null=null;
 const eventShapes=new Set<string>();
 const result=await new Promise<Record<string,unknown>>(resolve=>{
  let settled=false;let deadline:ReturnType<typeof setTimeout>;
  const finish=(status:string,httpStatus?:number)=>{if(settled)return;settled=true;clearTimeout(deadline);resolve({status,httpStatus,elapsedMs:Date.now()-began,firstByteMs,doneMs,bytes,contentCharacters,reasoningCharacters,finishReason,events,eventShapes:[...eventShapes],matchesRunningModel:config.model==='dots3-note-prev'});};
  const request=(url.protocol==='https:'?https:http).request({host:addresses[0],port:url.port?Number(url.port):url.protocol==='https:'?443:80,path:url.pathname+url.search,method:'POST',servername:url.protocol==='https:'?url.hostname:undefined,headers},response=>{
   response.on('data',(chunk:Buffer)=>{
    firstByteMs??=Date.now()-began;bytes+=chunk.length;pending+=chunk.toString('utf8');
    const lines=pending.split(/\r?\n/);pending=lines.pop()??'';
    for(const line of lines){if(!line.startsWith('data:'))continue;const data=line.slice(5).trim();if(data==='[DONE]'){doneMs??=Date.now()-began;continue;}try{const parsed=JSON.parse(data);events++;const choice=parsed.choices?.[0];const delta=choice?.delta??choice?.message??{};eventShapes.add(Object.keys(delta).sort().join(','));if(typeof delta.content==='string')contentCharacters+=delta.content.length;if(typeof delta.reasoning_content==='string')reasoningCharacters+=delta.reasoning_content.length;if(typeof choice?.finish_reason==='string')finishReason=choice.finish_reason;}catch{/* Count only valid provider events. */}}
   });
   response.on('end',()=>finish('ended',response.statusCode));
   response.on('error',()=>finish('response-error',response.statusCode));
  });
  request.on('error',()=>finish('request-error'));
  deadline=setTimeout(()=>{finish('probe-deadline');request.destroy();},30_000);
  request.end(body);
 });
 console.log(JSON.stringify(result));
}catch{console.log(JSON.stringify({status:'probe-setup-failed'}));process.exitCode=1;}
