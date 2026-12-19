import {readFile,writeFile,mkdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {createPromptSnapshot} from 'file:///C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/src/modules/prompts/prompt-bundle.ts';
import {compilePromptRequest} from 'file:///C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/src/modules/prompts/prompt-compiler.ts';
import {materializeContractDraft} from 'file:///C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/src/modules/syllabus/ai-contract-generator.ts';
import {runContractQualityGate} from 'file:///C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/src/modules/syllabus/contract-quality-gate.ts';
const out='D:/proj/learning_stack/docs/superpowers/progress/contract-prompt-consistency';
const prior='D:/proj/learning_stack/.learning-studio/cfa-adaptive/prompt-workbench/flows/flow-e722f769-11ff-4e1e-8603-5b3f73225f59';
await mkdir(out,{recursive:true});
const frozen=JSON.parse(await readFile(prior+'/snapshot.json','utf8'));
const failed=JSON.parse(await readFile(prior+'/steps/flow-e722f769-11ff-4e1e-8603-5b3f73225f59-step-002.json','utf8'));
const raw=await readFile(prior+'/steps/flow-e722f769-11ff-4e1e-8603-5b3f73225f59-step-000.raw.txt','utf8');
const draft=materializeContractDraft(failed.input.decoded,failed.input.context,raw);
const gate=runContractQualityGate({draft});
assert.equal(gate.ok,false);if(gate.ok)throw new Error('Unexpected pass');
assert(gate.issues.some(s=>s.includes('time_availability')));
assert(gate.issues.some(s=>s.includes('intent.subject')));
assert.equal(draft.assumptions.find(a=>a.key==='time_availability')?.confidence,'low');
assert.equal(draft.unresolved.find(a=>a.key==='time_availability')?.severity,'informational');
assert(draft.evidence.some(e=>e.rulePath==='intent.subject'));
const response=await fetch('http://127.0.0.1:4450/api/prompt-workbench');
if(!response.ok)throw new Error('Workspace unavailable '+response.status);
const workspace=await response.json();
const before=structuredClone((workspace.draft??workspace.active).bundle);
const bundle=structuredClone(before);
const key='course-contract.system.guidance';
bundle.texts[key]=bundle.texts[key].replace(
 '- evidence.rulePath 相对于 contract 内部，必须以实际顶层字段开头，不加 contract. 或 learningDesign.；嵌套路径保留父级，如 contentPolicy.loadRules，不能只写 loadRules。保留真实依据，不为合法路径伪造来源。',
 '- evidence 只记录学习设计契约的规则依据。rulePath 是相对于 contract 对象的字段路径，根字段仅允许 courseMode、learnerLevel、competencyGoal、competencyVerbs、progression、learningUnit、assessment、contentPolicy、interactionPolicy、masteryPolicy、grounding；可用实际存在的嵌套路径，例如 contentPolicy.requiredSections 或 progression[0].purpose。不要加 contract. 前缀，不允许 intent.subject、intent.*、assumptions.*、unresolved.* 或不存在的字段。intent 是对用户意图的摘要，不能作为 Contract 规则的路径；用户原话的来源应在它实际支持的契约字段下说明，不猜测改挂到其他字段。'
).replace(
 '- confidence 仅 high、medium、low；severity 仅 informational、needs-confirmation、blocking。低置信假设必须在 unresolved 中有相同 key，severity 为 needs-confirmation 或 blocking。未核验的官方年份、考纲、权重等也进入 unresolved，不作硬性事实。',
 '- confidence 仅 high、medium、low；severity 仅 informational、needs-confirmation、blocking。对每一个 confidence 为 "low" 的假设，逐项在 unresolved 中查找完全相同的 key，其 severity 必须为 "needs-confirmation" 或 "blocking"；仅 "informational" 不满足条件。例如未提供学习时间时，若推断 time_availability 且 confidence 为 low，必须同时声明 {"key":"time_availability","reason":"用户尚未提供学习时间，当前节奏只是可调整的暂定安排","severity":"needs-confirmation"}。不要为通过校验删除已有低置信假设、提高其 confidence、改变来源或冒充用户已经确认；未知时间不是用户提供的事实。需要真正阻断的未知项仍标 blocking，不为了生成成功而降级。未核验的官方年份、考纲、权重等也进入 unresolved，不作硬性事实。'
);
assert.notEqual(bundle.texts[key],before.texts[key]);
bundle.texts[key]+='\n逐条检查 assumptions：每条 low 假设在 unresolved 中是否有同 key 的 needs-confirmation/blocking；再逐条检查 evidence.rulePath：从 contract 本身按路径读取是否确实有该字段，根字段是否在以上白名单。两项都检查完再输出，不用提高置信度、删条目或猜测字段替代检查。';
const snapshot=createPromptSnapshot(bundle);
assert.deepEqual(Object.entries(bundle.texts).filter(([k])=>k!==key),Object.entries(before.texts).filter(([k])=>k!==key));
const context=frozen.prepared.context;
const request=compilePromptRequest('course-contract',context,snapshot);
assert(request.system.includes('intent.subject'));
assert(request.system.includes('仅 "informational" 不满足条件'));
assert(request.system.includes('progression[0].purpose'));
assert.equal(request.user,compilePromptRequest('course-contract',context,createPromptSnapshot(before)).user);
for(const [name,value] of Object.entries({workspace,before,bundle,request,'original-snapshot':frozen,'original-gate-detail':failed,'original-replay':{gate,normalization:draft.evidencePathNormalization},verification:{bundleHash:snapshot.bundleHash,changedParts:[key],otherPartsUnchanged:true,sameUserRequest:true,originalFailureStillRejected:true}}))
 await writeFile(out+'/'+name+'.json',JSON.stringify(value,null,2));
await writeFile(out+'/original-response.txt',raw);
console.log(JSON.stringify({bundleHash:snapshot.bundleHash,originalIssues:gate.issues,changedParts:[key],draftRevision:workspace.draft?.revisionId??null,seed:context.seed.seed}));
