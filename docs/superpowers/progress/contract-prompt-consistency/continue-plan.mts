import {readFile,writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {createPromptSnapshot} from 'file:///C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/src/modules/prompts/prompt-bundle.ts';
const dir='D:/proj/learning_stack/docs/superpowers/progress/contract-prompt-consistency';
const read=async n=>JSON.parse(await readFile(dir+'/'+n+'.json','utf8'));
const saved=await read('saved-workspace'),before=saved.draft.bundle,bundle=structuredClone(before);
bundle.texts['activity-plan.system.guidance']+='\n覆盖字符串是下游用来联接教学义务的原文键，不是需要润色的显示标题。输出前从输入 blueprint.learningGoal 逐字复制原字符串（包括原有句号及其他标点），检查它完整出现在顶层 requiredCoverage 和范围内最后一个已有教学槽的 requiredCoverage 中；只省略末尾句号也算不相等。不要改写、增删标点、截断或用语义相近的句子替代。同样检查所选阶段原文的完整性，不能仅靠摘要声称已覆盖；显示标题和局部 goal 仍可自然措辞。';
const snapshot=createPromptSnapshot(bundle);
const failed=await read('flow-e53a678b-ed3c-4917-b32a-e8dc25354dde/plan-gate');
const goal=failed.input.context.blueprint.learningGoal;
assert(failed.input.output.requiredCoverage.includes(goal.slice(0,-1))&&goal.endsWith('。'));
assert(!failed.input.output.requiredCoverage.includes(goal));
assert.deepEqual({...bundle,texts:{...bundle.texts,'activity-plan.system.guidance':before.texts['activity-plan.system.guidance']}},before);
await writeFile(dir+'/plan-working-bundle.json',JSON.stringify(bundle,null,2));
await writeFile(dir+'/plan-refinement.json',JSON.stringify({bundleHash:snapshot.bundleHash,changedPart:'activity-plan.system.guidance',actualDifference:'AI omitted final Chinese full stop in blueprint coverage key',canonicalGoal:goal,priorFlow:'flow-e53a678b-ed3c-4917-b32a-e8dc25354dde',inputSource:'actual upstream plan context; no synthesized plan'},null,2));
if(process.argv[2]!=='start'){console.log('Prepared plan guidance for review '+snapshot.bundleHash);process.exit(0);}
async function api(path,method='GET',body){const response=await fetch('http://127.0.0.1:4450/api/prompt-workbench'+path,{method,headers:{'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});const data=await response.json();if(!response.ok)throw new Error(JSON.stringify(data));return data;}
const latest=await api('');assert.equal(latest.draft.revisionId,saved.draft.revisionId,'Concurrent draft change');
await writeFile(dir+'/plan-saved-workspace.json',JSON.stringify(await api('/draft','PUT',{bundle,expectedDraftRevisionId:saved.draft.revisionId}),null,2));
const original=await read('original-snapshot');
const request={...original.prepared.input,promptBundle:bundle,startNodeId:'activity-plan',contextSource:'custom',startContext:failed.input.context,clientRequestId:'contract-plan-continuation-'+randomUUID()};
const {clientRequestId,...preview}=request;const checked=await api('/flow-preview','POST',preview);
await writeFile(dir+'/plan-preview.json',JSON.stringify(checked,null,2));
await writeFile(dir+'/plan-flow-request.json',JSON.stringify(request,null,2));
const run=await api('/flows','POST',request);
await writeFile(dir+'/plan-initial-run.json',JSON.stringify(run,null,2));
console.log(JSON.stringify({flowId:run.flowId,status:run.status,maxAICalls:run.maxAICalls,reusedUpstream:'flow-e53a678b-ed3c-4917-b32a-e8dc25354dde',canonicalGoal:goal}));
