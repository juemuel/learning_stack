import {writeFile} from 'node:fs/promises';
import {loadDotEnvFile} from 'file:///C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/src/server/config.ts';
import {aiGatewayConfigFromEnv} from 'file:///C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/src/modules/ai/ai-gateway.ts';
loadDotEnvFile('D:/proj/learning_stack/apps/learning-studio/.env');const config=aiGatewayConfigFromEnv(process.env);if(!config)throw new Error('No provider configured');
const url=new URL(config.baseUrl);if(url.protocol!=='https:'||url.hostname!=='note3-prev-api.askdiandian.com')throw new Error('Unexpected configured provider; no request sent');
url.pathname=url.pathname.replace(/\/chat\/completions\/?$/,'').replace(/\/$/,'')+'/models';url.search='';url.hash='';
const headers:Record<string,string>={accept:'application/json'};if(config.apiKey)headers[config.apiKeyHeader==='api-key'?'api-key':'Authorization']=config.apiKeyHeader==='api-key'?config.apiKey:'Bearer '+config.apiKey;
let result:unknown;try{const response=await fetch(url,{headers,redirect:'error',signal:AbortSignal.timeout(10000)});const raw=await response.text();let models:string[]=[];if(response.ok){try{const body=JSON.parse(raw);models=(Array.isArray(body.data)?body.data:[]).map((m:any)=>m.id).filter((id:any)=>typeof id==='string');}catch{}}
result={currentModel:config.model,listingStatus:response.status,availableModels:models};}catch{result={currentModel:config.model,listingStatus:'unavailable',availableModels:[]};}
await writeFile('D:/proj/learning_stack/docs/superpowers/progress/compact-activity-creation/model-listing.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));
