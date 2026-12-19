import {it,expect} from 'vitest';
import {ACCEPTED_PROMPTS,DEVELOPMENT_PROMPTS,createPromptSnapshot,contentHash} from '../../src/modules/prompts/prompt-bundle.js';
import {compilePromptRequest} from '../../src/modules/prompts/prompt-compiler.js';
import {examplePromptContext} from '../../src/modules/prompts/prompt-examples.js';
import {readFile} from 'node:fs/promises';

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
