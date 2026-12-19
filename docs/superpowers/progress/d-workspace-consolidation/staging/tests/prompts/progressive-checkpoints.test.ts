import {it,expect} from 'vitest';
import {ACCEPTED_PROMPTS,DEVELOPMENT_PROMPTS,createPromptSnapshot,contentHash} from '../../src/modules/prompts/prompt-bundle.js';
import {compilePromptRequest} from '../../src/modules/prompts/prompt-compiler.js';
import {examplePromptContext} from '../../src/modules/prompts/prompt-examples.js';
import {readFile} from 'node:fs/promises';

it.each([ACCEPTED_PROMPTS,DEVELOPMENT_PROMPTS].flatMap(bundle=>['activity-draft','activity-editor','activity-assessment'].map(node=>({bundle,node:node as 'activity-draft'|'activity-editor'|'activity-assessment',profile:bundle.baseProfile}))))('$profile / $node receives migrated reproducible operations and evidence-bounded extrapolation rules',async({bundle,node})=>{
 const {withProgressiveCheckpointGuidance}=await import('../../src/modules/prompts/activity-checkpoint-guidance.js');
 const before=structuredClone(bundle),migrated=withProgressiveCheckpointGuidance(bundle);
 const request=compilePromptRequest(node,examplePromptContext(node),createPromptSnapshot(migrated));
 expect(request.system).toContain('输入符号约定、初始状态、清除或重设残留参数');
 expect(request.system).toContain('影响结果的模式、单位与频率设置');
 expect(request.system).toContain('独立按实际算法复算，包括符号和单位');
 expect(request.system).toContain('计算结果、显示结果及其解释一致');
 expect(request.system).toContain('未核实精确按键或设备行为时');
 expect(request.system).toContain('可逐步验证的普通算术计算器操作');
 expect(request.system).toContain('不得声称特定型号按该步骤必得某结果');
 expect(request.system).toContain('不得将示例适用范围暗示为边界之外规律必不同或可能不同');
 expect(request.system).toContain('边界外的结论须由实际公式、已核实事实或反例支持');
 expect(request.system).toContain('只说明本次未演示的范围，不添加无依据的变化猜测');
 expect(bundle).toEqual(before);
 expect(withProgressiveCheckpointGuidance(migrated)).toEqual(migrated);
 expect({...migrated,texts:before.texts}).toEqual(before);
 for(const key of Object.keys(before.texts))if(!['activity-draft.system.guidance','activity-editor.system.guidance','activity-assessment.system.01.guidance'].includes(key))expect(migrated.texts[key]).toBe(before.texts[key]);
 if(node==='activity-assessment')expect(request.system).toContain('保持活动正文、题目数量、ID、顺序和绑定不变');
});

it('the reviewed device-operation flow keeps its original frozen prompt and execution hashes',async()=>{
 const snapshot=JSON.parse(await readFile('D:/proj/learning_stack/docs/superpowers/progress/workbench-library/flow-54bd0445-aaf9-4aa2-a499-4a5599b7ca4c/snapshot.json','utf8'));
 expect(createPromptSnapshot(snapshot.prepared.prompt.bundle).bundleHash).toBe(snapshot.prepared.prompt.bundleHash);
 expect(contentHash(snapshot.prepared)).toBe(snapshot.executionHash);
});

it.each([ACCEPTED_PROMPTS,DEVELOPMENT_PROMPTS].flatMap(bundle=>['activity-draft','activity-editor','activity-assessment'].map(node=>({bundle,node:node as 'activity-draft'|'activity-editor'|'activity-assessment',profile:bundle.baseProfile}))))('$profile / $node specifies numeric input, branch controls and necessary/sufficient boundaries',({bundle,node})=>{
 const request=compilePromptRequest(node,examplePromptContext(node),createPromptSnapshot(bundle));
 expect(request.system).toContain('单结果数字精确短答也必须明确单位、数位、舍入规则及输入格式');
 expect(request.system).toContain('trim 不负责数值等价');
 expect(request.system).toContain('常见数值等价表示');
 expect(request.system).toContain('不能以隐藏的答案字符串规定精度或末尾零');
 expect(request.system).toContain('无法在现有允许格式和 accepted.values 内可靠覆盖时，起草/编辑优先使用契约允许的选择题');
 expect(request.system).toContain('每个比较分支分别列明固定量、变化量、结果量与适用前提');
 expect(request.system).toContain('不能把某一分支的固定量声称为全流程不变');
 expect(request.system).toContain('独立复算每个分支的实际公式、数值与新增结论');
 expect(request.system).toContain('区分本课假设、示例适用范围与数学关系真正成立的必要条件');
 expect(request.system).toContain('不能把充分范围误写成必要条件');
 expect(request.system).toContain('充分/必要界限与全部实际公式一致');
 expect(request.system).toContain('不增加手写评分层、AI 评分或输出字段');
 if(node==='activity-assessment')expect(request.system).toContain('保持活动正文、题目数量、ID、顺序和绑定不变');
});

it.each([ACCEPTED_PROMPTS,DEVELOPMENT_PROMPTS].flatMap(bundle=>['activity-draft','activity-editor','activity-assessment'].map(node=>({bundle,node:node as 'activity-draft'|'activity-editor'|'activity-assessment',profile:bundle.baseProfile}))))('$profile / $node fixes classification scope, analogy limits and multi-result exact-answer formats',({bundle,node})=>{
 const request=compilePromptRequest(node,examplePromptContext(node),createPromptSnapshot(bundle));
 expect(request.system).toContain('明确观察主体、系统边界与唯一比较维度');
 expect(request.system).toContain('讲解、题干、选项、答案、反馈和 teachingSummary 使用同一维度');
 expect(request.system).toContain('复合动作先拆分可观察部分，或明示本题只比较哪一部分');
 expect(request.system).toContain('不能假设未明示的移动、位置或状态变化');
 expect(request.system).toContain('类比不能作为普遍事实或因果证明');
 expect(request.system).toContain('不能仅从删去一步或改变顺序推出必然相互依存');
 expect(request.system).toContain('明确类比成立范围、差异及实际观察能够支持和不能推出的结论');
 expect(request.system).toContain('多结果规则精确匹配短答必须在题面明确结果数量、顺序与无歧义分隔格式');
 expect(request.system).toContain('trim 只移除首尾空白，不会统一分隔符或内部空格');
 expect(request.system).toContain('在现有 normalize 和 accepted.values 内接受常见等价写法');
 expect(request.system).toContain('无法可靠覆盖常见等价写法时，起草/编辑优先使用契约允许的选择题');
 expect(request.system).toContain('不新增手写评分层或 AI 评分');
 if(node==='activity-assessment')expect(request.system).toContain('保持活动正文、题目数量、ID、顺序和绑定不变');
});

it.each([ACCEPTED_PROMPTS,DEVELOPMENT_PROMPTS].flatMap(bundle=>['activity-draft','activity-editor','activity-assessment'].map(node=>({bundle,node:node as 'activity-draft'|'activity-editor'|'activity-assessment',profile:bundle.baseProfile}))))('$profile / $node aligns question types, scoring, requested scenes and actual transfer',({bundle,node})=>{
 const snapshot=createPromptSnapshot(bundle),draftContext:any=structuredClone(examplePromptContext('activity-draft'));
 draftContext.previousSummaries.push('本次创作要求：用买菜和做饭的生活场景讲清阴阳，让零基础也能跟上。');
 const originalRequest=compilePromptRequest('activity-draft',draftContext,snapshot);
  const context=node==='activity-draft'?draftContext:node==='activity-editor'?{originalRequest,draft:(examplePromptContext(node) as any).draft}:{originalRequest,edited:(examplePromptContext(node) as any).edited};
  const request=compilePromptRequest(node,context,snapshot);
  // Existing assessment layout carries edited content/frozen requirements, not the original brief.
  if(node!=='activity-assessment')expect(request.user).toContain('买菜和做饭');
  expect(request.system).toContain('识别、应用和解释判断优先使用具体生活场景的 single-choice 或 multiple-choice');
  expect(request.system).toContain('规则判定 short-answer 只用于客观短值、标签或固定序列');
  expect(request.system).toContain('题面只要求该确定结果，不能同时要求开放解释');
  expect(request.system).toContain('开放解释不能由规则精确匹配可靠评分');
  expect(request.system).toContain('不得靠填充答案字数绕过检查');
  expect(request.system).toContain('逐项核对全部 accepted.values');
  expect(request.system).toContain('不新增 AI 评分');
  expect(request.system).toContain('本次创作明确要求的生活场景');
  expect(request.system).toContain('未演示的新生活情境');
  expect(request.system).toContain('不能用定义复述、换词识别或抽象释义替代新情境迁移');
  if(node==='activity-assessment'){
   expect(request.system).toContain('保持题目数量、ID、顺序和绑定不变');
   expect(request.system).toContain('只在既有题及允许字段内修正');
  }
});

it.each([ACCEPTED_PROMPTS,DEVELOPMENT_PROMPTS])('built-in draft/editor create progressive checkpoints within the cumulative contract budget',bundle=>{
 const snapshot=createPromptSnapshot(bundle);
 for(const node of ['activity-draft','activity-editor'] as const){
  const request=compilePromptRequest(node,examplePromptContext(node),snapshot);
  expect(request.system).toContain('3–4');
  expect(request.system).toContain('识别/理解 → 应用/区分 → 新情境迁移');
  expect(request.system).toContain('整版本累计');
  expect(request.system).toContain('题型为空');
  expect(request.system).toContain('生活化');
 }
 const assessment=compilePromptRequest('activity-assessment',examplePromptContext('activity-assessment'),snapshot);
 expect(assessment.system).toContain('不得新增、删除或重排题目');
 expect(assessment.system).toContain('数量、ID、顺序');
 expect(assessment.system).toContain('只能校核既有题');
 const guidance=bundle.texts['activity-assessment.system.01.guidance'];
 expect(guidance).not.toContain('剩余预算不足时减少题量');
});

it('guidance migration is idempotent and preserves each bundle edits, layout and protected schemas',async()=>{
 const {withProgressiveCheckpointGuidance}=await import('../../src/modules/prompts/activity-checkpoint-guidance.js');
 const bundle=structuredClone(DEVELOPMENT_PROMPTS);bundle.requestLayout='compact-v1';
 bundle.texts['activity-editor.system.guidance']+='\nmy editor edit';
 const before=structuredClone(bundle),after=withProgressiveCheckpointGuidance(bundle);
 expect(bundle).toEqual(before);expect(after.requestLayout).toBe('compact-v1');
 expect(after.texts['activity-editor.system.guidance']).toContain('my editor edit');
 expect(withProgressiveCheckpointGuidance(after)).toEqual(after);
 for(const key of Object.keys(before.texts))if(!['activity-draft.system.guidance','activity-editor.system.guidance','activity-assessment.system.01.guidance'].includes(key))expect(after.texts[key]).toBe(before.texts[key]);
 createPromptSnapshot(after);
});

it('previous frozen defaults still validate with unchanged schemas and hash',async()=>{
 for(const profile of ['accepted','development']){
  const old=JSON.parse(await readFile('D:/proj/learning_stack/docs/superpowers/progress/workbench-library/backend/before/src/modules/prompts/defaults/'+profile+'.json','utf8'));
  expect(createPromptSnapshot(old).bundleHash).toBe(contentHash(old));
 }
});

it('the failed real acceptance flow retains its original frozen prompt hash',async()=>{
 const snapshot=JSON.parse(await readFile('D:/proj/learning_stack/docs/superpowers/progress/workbench-library/flow-ee5290ab-b228-474a-a124-8b3ebb1ea710/snapshot.json','utf8'));
 expect(createPromptSnapshot(snapshot.prepared.prompt.bundle).bundleHash).toBe(snapshot.prepared.prompt.bundleHash);
 expect(contentHash(snapshot.prepared)).toBe(snapshot.executionHash);
});

it('the successful but pedagogically rejected acceptance flow keeps its frozen prompt and execution hashes',async()=>{
 const snapshot=JSON.parse(await readFile('D:/proj/learning_stack/docs/superpowers/progress/workbench-library/flow-750ab0d0-5219-40ce-8740-61cb18e04e43/snapshot.json','utf8'));
 expect(createPromptSnapshot(snapshot.prepared.prompt.bundle).bundleHash).toBe(snapshot.prepared.prompt.bundleHash);
 expect(contentHash(snapshot.prepared)).toBe(snapshot.executionHash);
});

it('the reviewed numeric acceptance flow keeps its original frozen prompt and execution hashes',async()=>{
 const snapshot=JSON.parse(await readFile('D:/proj/learning_stack/docs/superpowers/progress/workbench-library/flow-b1fb9463-d8dc-409c-9eff-766ca8cdaa83/snapshot.json','utf8'));
 expect(createPromptSnapshot(snapshot.prepared.prompt.bundle).bundleHash).toBe(snapshot.prepared.prompt.bundleHash);
 expect(contentHash(snapshot.prepared)).toBe(snapshot.executionHash);
});

it('empty format allowance and a one-question remaining budget stay unchanged in real requests',()=>{
 const ctx:any=structuredClone(examplePromptContext('activity-draft'));
 ctx.learningDesign.assessment.formats=[];
 ctx.remainingLoadBudget={'question-count':1};
 const rule=ctx.remainingLoadBudget;
 const before=structuredClone(ctx),snapshot=createPromptSnapshot(DEVELOPMENT_PROMPTS);
 const request=compilePromptRequest('activity-draft',ctx,snapshot);
 const body=JSON.parse(request.user);
 expect(body.learningDesign.assessment.formats).toEqual([]);
 expect(body.remainingLoadBudget).toEqual(rule);
 expect(ctx).toEqual(before);
});
