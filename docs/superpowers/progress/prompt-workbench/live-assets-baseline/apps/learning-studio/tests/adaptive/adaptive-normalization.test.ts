import { expect, it } from 'vitest';
import { AIAdaptiveGenerator } from '../../src/modules/adaptive/ai-adaptive-generator.js';
import { validateActivity } from '../../src/modules/adaptive/adaptive-quality-gate.js';
import { harness, activity } from './adaptive-fixtures.js';
import type { ActivityContext } from '../../src/modules/adaptive/adaptive-generator.js';
async function fixture(value: 'missing' | true | null = 'missing') {
  const h=await harness();
  const slot={slotId:'activity-one',order:0,title:'Value',goal:h.context.blueprint.learningGoal,dependsOn:[],requiredCoverage:[h.context.blueprint.learningGoal],requiredSections:h.context.learningDesign.contentPolicy.requiredSections};
  const ctx:ActivityContext={...h.context,runId:h.run.runId,slot,plan:{planId:'plan-'+ '1'.repeat(16),identity:h.context.identity,slots:[slot],requiredCoverage:slot.requiredCoverage,inputHash:'1'.repeat(64),generatedAt:'2026-10-08T00:00:00.000Z'},history:[],evidence:[],evidenceState:'unknown',remainingLoadBudget:{}};
  ctx.learningDesign.assessment.formats=['short-answer'];
  const output=activity(ctx) as unknown as Record<string,any>;
  output.activity.questionBindings=[{bindingId:'b',questionId:'q',placement:'activity-end',required:true,order:0}];
  output.activity.completionRule={type:'required-questions-correct'};
  output.questions=[{id:'q',type:'short-answer',prompt:'100元年利率10%，两年FV？仅数字。',feedback:{correct:'121',incorrect:'Use prior balance'},knowledgePointIds:[],reviewable:true,accepted:{normalize:'trim',values:['121']},...(value==='missing'?{}:{aiEnhanceFeedback:value})}];
  return {h,ctx,output};
}
it('missing no-AI-grade metadata is safely compiled with raw and exact diff preserved',async()=>{
  const {ctx,output}=await fixture();
  const raw=JSON.stringify(output);
  const captures:string[]=[];const changes:unknown[]=[];
  const provider=new AIAdaptiveGenerator({complete:async()=>raw},async text=>{captures.push(text)},async diff=>{changes.push(diff)});
  const generated=await provider.generateActivity(ctx);
  expect((generated.questions[0] as any).aiEnhanceFeedback).toBe(false);
  const restored=structuredClone(generated) as any;delete restored.questions[0].aiEnhanceFeedback;
  expect(restored).toEqual(output);
  expect(captures).toEqual([raw,raw]);
  expect(changes).toEqual([[{path:'questions[0].aiEnhanceFeedback',from:'missing',to:false}]]);
  expect((await validateActivity(ctx,generated)).ok).toBe(true);
});
it.each([true,null] as const)('explicit %s is not silently downgraded and gate rejects',async value=>{
  const {ctx,output}=await fixture(value);const changes:unknown[]=[];
  const provider=new AIAdaptiveGenerator({complete:async()=>JSON.stringify(output)},async()=>{},async diff=>{changes.push(diff)});
  const generated=await provider.generateActivity(ctx);
  expect((generated.questions[0] as any).aiEnhanceFeedback).toBe(value);
  expect((await validateActivity(ctx,generated)).ok).toBe(false);expect(changes).toEqual([]);
});
it('no other required fields are defaulted or repaired',async()=>{
  const {ctx,output}=await fixture();delete output.questions[0].reviewable;
  const provider=new AIAdaptiveGenerator({complete:async()=>JSON.stringify(output)},async()=>{},async()=>{});
  const generated=await provider.generateActivity(ctx);
  expect(generated.questions[0]).not.toHaveProperty('reviewable');
  expect((await validateActivity(ctx,generated)).ok).toBe(false);
});
it('failed normalization audit prevents candidate compilation',async()=>{
  const {ctx,output}=await fixture();
  const provider=new AIAdaptiveGenerator({complete:async()=>JSON.stringify(output)},async()=>{},async()=>{throw new Error('normalization audit unavailable')});
  await expect(provider.generateActivity(ctx)).rejects.toThrow('normalization audit unavailable');
});
it('per-attempt capture carries normalization audit into immutable private diagnostics',async()=>{
  const {h,ctx,output}=await fixture();const jobId='adapt-job-'+ '8'.repeat(16);
  const provider=new AIAdaptiveGenerator({complete:async()=>JSON.stringify(output)}).withCaptureRaw(
    (raw,metadata)=>h.store.captureRaw(jobId,1,raw,metadata?{...metadata,inputHash:"1".repeat(64)}:undefined),diff=>h.store.captureNormalization(jobId,1,diff));
  await provider.generateActivity(ctx);
  const {readFile}=await import('node:fs/promises');const {join}=await import('node:path');
  const dir=join(h.root,'adaptive-diagnostics',jobId);
  expect(await readFile(join(dir,'1.txt'),'utf8')).toBe(JSON.stringify(output));
  expect(await readFile(join(dir,'1.draft.txt'),'utf8')).toBe(JSON.stringify(output));
  const draftAudit=JSON.parse(await readFile(join(dir,'1.draft.json'),'utf8'));
  const finalAudit=JSON.parse(await readFile(join(dir,'1.json'),'utf8'));
  expect(draftAudit).toMatchObject({phase:'draft',inputHash:'1'.repeat(64),pipelineVersion:'adaptive-ai-editor-v1'});
  expect(finalAudit).toMatchObject({phase:'final',inputHash:'1'.repeat(64),pipelineVersion:'adaptive-ai-editor-v1'});
  expect(draftAudit.requestHash).not.toBe(finalAudit.requestHash);
  const audit=JSON.parse(await readFile(join(dir,'1.normalization.json'),'utf8'));
  expect(audit).toMatchObject({ruleVersion:'adaptive-short-answer-no-ai-default-v1',changes:[{path:'questions[0].aiEnhanceFeedback',from:'missing',to:false}]});
  await expect(h.store.captureNormalization(jobId,1,[])).rejects.toThrow();
});
it('syntactically invalid arrays fail without guessing or publishing inner fragments',async()=>{
  const {ctx}=await fixture();
  const raw='{"activity":{"contentBlocks":[{"type":"prose","paragraphs":["hello"}]}},"questions":[]}';
  const provider=new AIAdaptiveGenerator({complete:async()=>raw},async()=>{},async()=>{});
  const generated=await provider.generateActivity(ctx).catch(()=>null);
  if(generated!==null) expect((await validateActivity(ctx,generated)).ok).toBe(false);
});

it.each(['plan','activity'] as const)('malformed wrappers never publish a valid inner %s payload',async kind=>{
  const {ctx,output}=await fixture();output.questions[0].aiEnhanceFeedback=false;
  const inner=kind==='plan'?{slots:ctx.plan.slots,requiredCoverage:ctx.slot.requiredCoverage}:output;
  const raw='{"broken":['+JSON.stringify(inner)+'}';const captured:string[]=[];
  const generator=new AIAdaptiveGenerator({complete:async()=>raw},async text=>{captured.push(text)},async()=>{});
  await expect(kind==='plan'?generator.plan(ctx):generator.generateActivity(ctx)).rejects.toThrow('not valid JSON');
  expect(captured).toEqual([raw]);
});
it('complete BOM JSON and complete JSON fences remain accepted without narrative extraction',async()=>{
  const {ctx,output}=await fixture();output.questions[0].aiEnhanceFeedback=false;
  for(const raw of ['\uFEFF'+JSON.stringify(output),'```json\n'+JSON.stringify(output)+'\n```']){
    const generator=new AIAdaptiveGenerator({complete:async()=>raw},async()=>{},async()=>{});
    expect(await generator.generateActivity(ctx)).toEqual(output);
  }
});

it('only final response defaults omitted metadata; editor sees untouched draft questions',async()=>{
  const {ctx,output}=await fixture();const final=structuredClone(output);final.questions[0].aiEnhanceFeedback=false;
  const requests:Array<{system:string;user:string}>=[];const changes:unknown[]=[];
  const provider=new AIAdaptiveGenerator({complete:async request=>{requests.push(request);return JSON.stringify(requests.length===1?output:final)}},async()=>{},async diff=>{changes.push(diff)});
  expect(await provider.generateActivity(ctx)).toEqual(final);expect(changes).toEqual([]);
  expect(JSON.parse(requests[1]!.user).draft.questions[0]).not.toHaveProperty('aiEnhanceFeedback');
});
it('editor malformed wrapper is captured but cannot yield its valid nested activity',async()=>{
  const {ctx,output}=await fixture();let calls=0;const captured:string[]=[];const raw='{"broken":['+JSON.stringify(output)+'}';
  const provider=new AIAdaptiveGenerator({complete:async()=>++calls===1?JSON.stringify(output):raw},async text=>{captured.push(text)},async()=>{});
  await expect(provider.generateActivity(ctx)).rejects.toThrow('not valid JSON');expect(calls).toBe(2);expect(captured).toEqual([JSON.stringify(output),raw]);
});
