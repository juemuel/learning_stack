import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
const root='C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio';
async function replace(p,a,b){const s=await readFile(join(root,p),'utf8');if(!s.includes(a))throw new Error('Missing anchor '+p);await writeFile(join(root,p),s.replace(a,b));}
await replace('src/shared/prompt-contracts.ts','baseProfile: PromptProfile; texts:','baseProfile: PromptProfile; requestLayout?: "compact-v1"; texts:');
await replace('src/modules/prompts/prompt-bundle.ts','if(Object.keys(obj).sort().join(",")!=="baseProfile,schemaVersion,texts" ||','const keys=Object.keys(obj).sort().join(",");\n if((keys!=="baseProfile,schemaVersion,texts" && keys!=="baseProfile,requestLayout,schemaVersion,texts") || (Object.hasOwn(obj,"requestLayout") && obj.requestLayout!=="compact-v1") ||');
await writeFile(join(root,'src/modules/prompts/compact-request-layout.ts'),`import {isDeepStrictEqual} from 'node:util';
import type {PromptNodeId} from '../../shared/prompt-contracts.js';
import type {AIGatewayRequest} from '../ai/ai-gateway.js';
function record(value:unknown):value is Record<string,unknown>{return value!==null&&typeof value==='object'&&!Array.isArray(value);}
const editorLayoutNotice='\\n\\n【compact-v1 请求布局说明】原始起草要求仍然有效。旧 originalRequest.user 的全部内容对应当前 context；旧 originalRequest.system 对应 originalInstructions，若该字段省略则与追加本说明前的编辑 system 完全相同；旧原请求其他选项对应 originalRequestOptions（省略表示没有其他选项）。引用 originalRequest 时请读取这些等效字段，继续遵守原始教学与输出规则。';
/** Only proven duplication is projected; source records and caller values remain intact. */
export function compactPromptRequest(nodeId:PromptNodeId,request:AIGatewayRequest):AIGatewayRequest {
 if(nodeId!=='activity-draft'&&nodeId!=='activity-editor')return request;
 let user:unknown;try{user=JSON.parse(request.user);}catch{return request;}if(!record(user))return request;
 if(nodeId==='activity-draft'){
  const requirements=user.outputRequirements;if(!record(requirements)||!Array.isArray(requirements.rules)||!requirements.rules.every(r=>typeof r==='string'))return request;
  const rules=[...new Set(requirements.rules)];if(rules.length===requirements.rules.length)return request;
  requirements.rules=rules;return {...request,user:JSON.stringify(user,null,2)};
 }
 const original=user.originalRequest;
 if(!record(original)||typeof original.system!=='string'||typeof original.user!=='string'||!record(user.context)||Object.hasOwn(user,'originalInstructions')||Object.hasOwn(user,'originalRequestOptions'))return request;
 let originalContext:unknown;try{originalContext=JSON.parse(original.user);}catch{return request;}
 if(!isDeepStrictEqual(user.context,originalContext))return request;
 const options=Object.fromEntries(Object.entries(original).filter(([key])=>key!=='system'&&key!=='user'));
 delete user.originalRequest;
 if(original.system!==request.system)user.originalInstructions=original.system;
 if(Object.keys(options).length)user.originalRequestOptions=options;
 return {...request,system:request.system+editorLayoutNotice,user:JSON.stringify(user,null,2)};
}
`);
await replace('src/modules/prompts/prompt-compiler.ts','import type { PromptNodeId }','import { compactPromptRequest } from "./compact-request-layout.js";\nimport type { PromptNodeId }');
await replace('src/modules/prompts/prompt-compiler.ts','export function compilePromptRequest(','function compileUnprojectedRequest(');
const compiler='src/modules/prompts/prompt-compiler.ts';await writeFile(join(root,compiler),(await readFile(join(root,compiler),'utf8'))+`\nexport function compilePromptRequest(nodeId:PromptNodeId,context:unknown,snapshot:PromptSnapshot):AIGatewayRequest {\n const request=compileUnprojectedRequest(nodeId,context,snapshot);\n return snapshot.bundle.requestLayout==="compact-v1"?compactPromptRequest(nodeId,request):request;\n}\n`);
await replace('src/web/api/prompt-client.ts','baseProfile: profile, texts:','baseProfile: profile, requestLayout: z.literal("compact-v1").optional(), texts:');
