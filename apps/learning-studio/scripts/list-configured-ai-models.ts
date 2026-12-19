/** Read-only model capability check; print only HTTP status and model IDs, never credentials or body. */
import http from 'node:http';
import https from 'node:https';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadDotEnvFile} from '../src/server/config.js';
import {aiGatewayConfigFromEnv,resolvePublicEndpoint,AIGatewayError} from '../src/modules/ai/ai-gateway.js';
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
loadDotEnvFile(resolve(repoRoot, 'apps/learning-studio/.env'));
try {
  const config=aiGatewayConfigFromEnv(process.env);if(!config)throw new Error('missing');
  const {url,addresses}=await resolvePublicEndpoint(config.baseUrl);
  const path=url.pathname.replace(/\/+$/,'').replace(/\/chat\/completions$/,'');
  url.pathname=path.endsWith('/v1')?path+'/models':path+'/v1/models';
  const transport=url.protocol==='https:'?https:http;
  const result=await new Promise<{status:number,body:string}>((resolve,reject)=>{
    const headers:Record<string,string>={Host:url.host};
    if(config.apiKey)headers[config.apiKeyHeader==='api-key'?'api-key':'Authorization']=config.apiKeyHeader==='api-key'?config.apiKey:'Bearer '+config.apiKey;
    const req=transport.request({hostname:addresses[0],port:url.port||undefined,path:url.pathname+url.search,method:'GET',headers,...(url.protocol==='https:'?{servername:url.hostname}:{}),agent:false},res=>{
      let body='';res.setEncoding('utf8');res.on('data',chunk=>{body+=chunk;if(body.length>2*1024*1024)req.destroy(new Error('too large'))});res.on('end',()=>resolve({status:res.statusCode??0,body}));res.on('error',reject);
    });req.setTimeout(30000,()=>req.destroy(new Error('timeout')));req.on('error',reject);req.end();
  });
  if(result.status<200||result.status>=300)console.log(JSON.stringify({ok:false,status:result.status,modelListSupported:false}));
  else {const parsed=JSON.parse(result.body);const ids=(Array.isArray(parsed.data)?parsed.data:[]).map((m:unknown)=>m&&typeof m==='object'&&(typeof (m as any).id==='string')?(m as any).id:null).filter(Boolean);console.log(JSON.stringify({ok:true,status:result.status,modelIds:ids}));}
} catch(error) {console.log(JSON.stringify({ok:false,category:error instanceof AIGatewayError?error.reason:'request-or-json-failed'}));}
