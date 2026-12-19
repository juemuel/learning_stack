import {readFile,writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {createPromptSnapshot} from 'file:///C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/src/modules/prompts/prompt-bundle.ts';
const dir='D:/proj/learning_stack/docs/superpowers/progress/contract-prompt-consistency';
const read=async n=>JSON.parse(await readFile(dir+'/'+n+'.json','utf8'));
const saved=await read('plan-saved-workspace'),before=saved.draft.bundle,bundle=structuredClone(before);
bundle.texts['activity-editor.system.guidance']+='\n定稿前逐条联接检查 activity.questionBindings：用每条 questionId 找到 questions 中的实际题目，再根据真实 type 核对 required。self-check 和 recall-prompt 只能 required:false；只要出现其中任一种，必须检查对应绑定，不可沿用初稿中错误的 required:true。这类开放自检不是可规则判分题，不能用它来满足 required-questions-correct；其余允许且能规则判分的题目可保留为必做，完成规则应与实际绑定一致。保留有价值的自检为选做，不删除自检来隐藏问题，也不把开放自检只改类型名伪装成客观题。保留正文中准确的禁止用途和边界声明，不为避免词面误报删除这些说明。';
const snapshot=createPromptSnapshot(bundle);
assert.deepEqual({...bundle,texts:{...bundle.texts,'activity-editor.system.guidance':before.texts['activity-editor.system.guidance']}},before);
await writeFile(dir+'/editor-working-bundle.json',JSON.stringify(bundle,null,2));
await writeFile(dir+'/editor-refinement.json',JSON.stringify({hash:snapshot.bundleHash,changedPart:'activity-editor.system.guidance',reason:'actual required self-check remains invalid; AI must revise bindings truthfully'},null,2));
if(process.argv[2]!=='start'){console.log('Prepared editor guidance for review '+snapshot.bundleHash);process.exit(0);}
async function api(path,method='GET',body){const r=await fetch('http://127.0.0.1:4450/api/prompt-workbench'+path,{method,headers:{'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});const data=await r.json();if(!r.ok)throw new Error(JSON.stringify(data));return data;}
const latest=await api('');assert.equal(latest.draft.revisionId,saved.draft.revisionId,'Concurrent draft modification');
await writeFile(dir+'/editor-saved-workspace.json',JSON.stringify(await api('/draft','PUT',{bundle,expectedDraftRevisionId:saved.draft.revisionId}),null,2));
const failed=await read('flow-87e799ef-15c2-4efa-a73d-30e703588dab/activity-final-gate');
const editor=await read('flow-87e799ef-15c2-4efa-a73d-30e703588dab/ai-activity-editor');
const original=await read('original-snapshot');
const request={...original.prepared.input,promptBundle:bundle,startNodeId:'activity-editor',contextSource:'custom',startContext:{originalRequest:editor.input.originalRequest,draft:failed.input.payload},clientRequestId:'contract-editor-continuation-'+randomUUID()};
const {clientRequestId,...preview}=request;await writeFile(dir+'/editor-preview.json',JSON.stringify(await api('/flow-preview','POST',preview),null,2));
await writeFile(dir+'/editor-flow-request.json',JSON.stringify(request,null,2));
const run=await api('/flows','POST',request);await writeFile(dir+'/editor-initial-run.json',JSON.stringify(run,null,2));
console.log(JSON.stringify({flowId:run.flowId,maxAICalls:run.maxAICalls,source:'actual rejected edited payload and its original frozen activity request; no manual payload repair'}));
