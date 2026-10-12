import { it, expect } from 'vitest';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AiContractGenerator, materializeContractDraft } from '../../src/modules/syllabus/ai-contract-generator.js';
import { runContractQualityGate } from '../../src/modules/syllabus/contract-quality-gate.js';
import { PromptFlowService } from '../../src/modules/prompts/prompt-flow-service.js';
import { recordingFlowGateway, flowInput, waitForFlow } from '../prompts/fixtures/prompt-flow-fixtures.js';

it.each([['contract-prefix-real-failure.json',4],['contract-prefix-latest-failure.json',3]])('replays preserved real failure %s without changing input and rejects unknown complete paths', async (fixtureName, changeCount) => {
 const record=JSON.parse(await readFile(new URL('./fixtures/'+fixtureName,import.meta.url),'utf8'));
 const original=structuredClone(record.input.decoded);
 const draft=materializeContractDraft(record.input.decoded,record.input.context);
 expect(runContractQualityGate({draft}).ok).toBe(true);
 expect(draft.evidencePathNormalization).toHaveLength(changeCount);
 expect(record.input.decoded).toEqual(original);
 const malformed=structuredClone(original);
 malformed.evidence[0].rulePath='contentPolicy.nonexistent';
 expect(runContractQualityGate({draft:materializeContractDraft(malformed,record.input.context)})).toMatchObject({ok:false});
 malformed.evidence[0].rulePath='contract.contentPolicy.nonexistent';
 const refused=materializeContractDraft(malformed,record.input.context);
 expect(refused.evidence[0].rulePath).toBe('contract.contentPolicy.nonexistent');
 expect(runContractQualityGate({draft:refused}).ok).toBe(false);
});

it('persists conversion records in flow step and keeps original AI response and upstream context', async () => {
 const recording=recordingFlowGateway({transform:(node,payload)=>{
  if(node==='course-contract')payload.evidence=[{rulePath:'contract.contentPolicy.loadRules',source:'ai-inferred',note:'fixture evidence'}];
  return payload;
 }});
 const service=await PromptFlowService.open({root:await mkdtemp(join(tmpdir(),'path-flow-')),gateway:recording.gateway,model:'recorded-fixture'});
 const run=await waitForFlow(service,(await service.start(flowInput())).flowId);
 expect(run.status).toBe('succeeded');
 expect(run.actualAICalls).toBe(5);
 const step=run.steps.find((s:any)=>s.templateStepId==='contract-materialize-and-gate');
 const detail=await service.step(run.flowId,step.stepId);
 expect(detail.normalization).toEqual([{index:0,from:'contract.contentPolicy.loadRules',to:'contentPolicy.loadRules',reason:'verified-contract-prefix'}]);
 expect((detail.output as any).evidence[0].rulePath).toBe('contentPolicy.loadRules');
 const ai=run.steps.find((s:any)=>s.templateStepId==='ai:course-contract');
 expect((await service.step(run.flowId,ai.stepId)).raw).toContain('contract.contentPolicy.loadRules');
});
it('production generator retains exact provider response with conversion audit', async () => {
 const record=JSON.parse(await readFile(new URL('./fixtures/contract-prefix-latest-failure.json',import.meta.url),'utf8'));
 const raw=JSON.stringify(record.input.decoded,null,2);
 const generator=new AiContractGenerator({complete:async()=>raw});
 const draft=await generator.generate(record.input.context);
 expect(draft.generationResponseRaw).toBe(raw);
 expect(draft.evidencePathNormalization).toHaveLength(3);
 expect(draft.evidence[0].rulePath).toBe('progression');
});