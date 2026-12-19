import {it,expect} from 'vitest';
import {ACCEPTED_PROMPTS,DEVELOPMENT_PROMPTS,createPromptSnapshot,contentHash} from '../../src/modules/prompts/prompt-bundle.js';
import {compilePromptRequest} from '../../src/modules/prompts/prompt-compiler.js';
import {examplePromptContext} from '../../src/modules/prompts/prompt-examples.js';
import {readFile} from 'node:fs/promises';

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
