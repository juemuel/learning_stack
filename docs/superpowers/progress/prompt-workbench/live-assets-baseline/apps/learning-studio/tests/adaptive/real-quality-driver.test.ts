import { expect, it } from 'vitest';
import { simulatedAnswers } from '../../scripts/adaptive-real-quality-inputs.js';
import type { Question } from '../../src/shared/version-contracts.js';
const common = { id:'q', feedback:{correct:'OK',incorrect:'Retry'},knowledgePointIds:[],reviewable:true };
it('synthetic PV wrong attempt is the stated nominal future amount, not an invalid free string',()=>{
  const q: Question = {...common,type:'short-answer',prompt:'一年后希望收到 5,000 元，年利率4%，现在应存入多少元（现值）？保留两位小数。',accepted:{normalize:'trim',values:['4807.69']},aiEnhanceFeedback:false};
  expect(simulatedAnswers(q)).toEqual({correct:'4807.69',wrong:'5000',reasoning:'将题目名义现金金额直接当作换算后的金额，忽略计息或折现'});
});
it('synthetic choice error has an explicit misconception selected from actual question choices',()=>{
  const q:Question = {...common,type:'single-choice',prompt:'为何折现？',choices:[{id:'a',text:'为了记账'},{id:'b',text:'要考虑机会成本'},{id:'c',text:'未来的钱乘以1+r得到现值'}],correctChoiceId:'b'};
  expect(simulatedAnswers(q)).toEqual({correct:'b',wrong:'c',reasoning:'未来的钱乘以1+r得到现值'});
});
it('driver refuses to invent semantic errors for a required prose exact-match answer',()=>{
  const q:Question={...common,type:'short-answer',prompt:'解释折现原因',accepted:{normalize:'trim',values:['未来的钱应换算到今天以考虑机会成本']},aiEnhanceFeedback:false};
  expect(()=>simulatedAnswers(q)).toThrow(/objective numeric/);
});

it('replaying an experiment must use a fresh artifact directory and preserve previous raw output',async()=>{
  const {prepareQualityOutput}=await import('../../scripts/adaptive-real-quality-inputs.js');
  const {mkdtemp,writeFile,readFile,rm}=await import('node:fs/promises');const {tmpdir}=await import('node:os');const {join}=await import('node:path');
  const directory=await mkdtemp(join(tmpdir(),'real-quality-output-test-'));
  try {await prepareQualityOutput(directory);await writeFile(join(directory,'request-01.raw.txt'),'previous real model response');
    await expect(prepareQualityOutput(directory)).rejects.toThrow('fresh output directory');
    expect(await readFile(join(directory,'request-01.raw.txt'),'utf8')).toBe('previous real model response');
  } finally {await rm(directory,{recursive:true,force:true});}
});

it('driver refuses a synthetic wrong value that is accepted by another legal whitelist entry',()=>{
  const q:Question={...common,type:'short-answer',prompt:'一年后收到220元，10%利率，现在现值多少？',accepted:{normalize:'trim',values:['200','220']},aiEnhanceFeedback:false};
  expect(()=>simulatedAnswers(q)).toThrow('Cannot derive a genuine');
});
it('actual judgments are preserved before either wrong or correct mismatch invalidates the branch',async()=>{
  const {recordAndAssertSimulatedJudgment}=await import('../../scripts/adaptive-real-quality-inputs.js');
  const retained:unknown[]=[];
  await expect(recordAndAssertSimulatedJudgment(async()=>{retained.push({result:'correct'})},{result:'correct'},'incorrect')).rejects.toThrow('Expected incorrect');
  await expect(recordAndAssertSimulatedJudgment(async()=>{retained.push({result:'incorrect'})},{result:'incorrect'},'correct')).rejects.toThrow('Expected correct');
  expect(retained).toEqual([{result:'correct'},{result:'incorrect'}]);
});


it('sampling classifies plan, draft and editor with the actual frozen activity context',async()=>{
  const helpers=await import('../../scripts/adaptive-real-quality-inputs.js');
  const prompts=await import('../../src/modules/adaptive/ai-adaptive-generator.js');
  const classify=helpers.qualityRequestContext;expect(typeof classify).toBe('function');
  const context={runId:'run-test',slot:{slotId:'second',order:1},history:[{summary:'actual history'}]};
  const originalRequest={system:prompts.ACTIVITY_SYSTEM_PROMPT,user:JSON.stringify(context)};
  expect(classify({system:prompts.PLAN_SYSTEM_PROMPT,user:'{"blueprint":{}}'})).toEqual({phase:'plan',context:{blueprint:{}}});
  expect(classify(originalRequest)).toEqual({phase:'draft',context});
  expect(classify({system:prompts.ACTIVITY_EDITOR_SYSTEM_PROMPT,user:JSON.stringify({context,originalRequest,draft:{}})})).toEqual({phase:'editor',context});
  expect(()=>classify({system:'unrecognized',user:JSON.stringify(context)})).toThrow('Unknown');
  expect(()=>classify({system:prompts.ACTIVITY_EDITOR_SYSTEM_PROMPT,user:JSON.stringify({originalRequest,draft:{}})})).toThrow('context');
});
it('both later draft and editor requests wait for validated actual HTTP judgments',async()=>{
  const helpers=await import('../../scripts/adaptive-real-quality-inputs.js');const prompts=await import('../../src/modules/adaptive/ai-adaptive-generator.js');
  const assertAllowed=helpers.assertQualityRequestAllowed;expect(typeof assertAllowed).toBe('function');
  const context={runId:'run-test',slot:{slotId:'second',order:1},history:[]};
  const draft={system:prompts.ACTIVITY_SYSTEM_PROMPT,user:JSON.stringify(context)};
  const editor={system:prompts.ACTIVITY_EDITOR_SYSTEM_PROMPT,user:JSON.stringify({context,originalRequest:draft,draft:{}})};
  for(const request of [draft,editor]){
    await expect(assertAllowed(request,new Map())).rejects.toThrow('no next-activity network call sent');
    await expect(assertAllowed(request,new Map([['run-test',{ready:Promise.resolve(false)}]]))).rejects.toThrow('no next-activity network call sent');
    await expect(assertAllowed(request,new Map([['run-test',{ready:Promise.resolve(true)}]]))).resolves.toMatchObject({context});
  }
});
it('polling covers all independent phase timeouts plus final storage margin',async()=>{
  const helper=(await import('../../scripts/adaptive-real-quality-inputs.js')).qualityGenerationWaitBudget;expect(typeof helper).toBe('function');
  expect(helper(180000,1)).toBe(570000);expect(helper(180000,2)).toBe(390000);
  expect(helper(240000,1)).toBe(750000);expect(helper(240000,2)).toBe(510000);
});


it.each(['plan','draft','editor'] as const)('%s diagnostic refuses valid inner JSON inside an invalid outer response',async phase=>{
  const {parseQualityResponse,qualityRequestContext}=await import('../../scripts/adaptive-real-quality-inputs.js');
  const prompts=await import('../../src/modules/adaptive/ai-adaptive-generator.js');
  const context={runId:'run-test',slot:{slotId:'first',order:0},history:[]};
  const originalRequest={system:prompts.ACTIVITY_SYSTEM_PROMPT,user:JSON.stringify(context)};
  const request=phase==='plan'?{system:prompts.PLAN_SYSTEM_PROMPT,user:'{}'}:phase==='draft'?originalRequest:{system:prompts.ACTIVITY_EDITOR_SYSTEM_PROMPT,user:JSON.stringify({context,originalRequest,draft:{}})};
  expect(qualityRequestContext(request).phase).toBe(phase);
  const inner=phase==='plan'?{slots:[],requiredCoverage:[]}:{activity:{id:'first'},questions:[],coveredGoals:[],teachingSummary:'actual payload'};
  for(const raw of ['{"broken":['+JSON.stringify(inner)+'}', 'narrative '+JSON.stringify(inner),'```json\n'+JSON.stringify(inner)+'\n``` trailing']){
    expect(()=>parseQualityResponse(raw)).toThrow();
  }
});
it('diagnostic accepts complete BOM and complete JSON fences exactly as production',async()=>{
  const {parseQualityResponse}=await import('../../scripts/adaptive-real-quality-inputs.js');
  const payload={activity:{id:'first'},questions:[],coveredGoals:[],teachingSummary:'complete'};
  for(const raw of ['\uFEFF'+JSON.stringify(payload),'```json\n'+JSON.stringify(payload)+'\n```']){
    expect(parseQualityResponse(raw)).toEqual(payload);
  }
});
