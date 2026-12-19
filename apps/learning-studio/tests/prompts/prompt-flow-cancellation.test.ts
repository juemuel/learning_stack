import {expect,it} from 'vitest';
import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {PromptFlowService} from '../../src/modules/prompts/prompt-flow-service.js';
import {flowInput} from './fixtures/prompt-flow-fixtures.js';
import type {AIGateway} from '../../src/modules/ai/ai-gateway.js';

it('cancels only the selected flow and never starts its downstream calls',async()=>{
 let calls=0;
 const root=await mkdtemp(join(tmpdir(),'flow-cancel-'));
 const service=await PromptFlowService.open({root,model:'offline',gateway:{complete:async()=>{calls++;return new Promise<string>(()=>{});}}});
 const first=await service.start(flowInput());
 const second=await service.start(flowInput());
 while((await service.get(first.flowId)).actualAICalls!==1||(await service.get(second.flowId)).actualAICalls!==1)await new Promise(resolve=>setTimeout(resolve,5));
 const cancelled=await service.cancel(first.flowId);
 expect(cancelled.status).toBe('interrupted');
 expect(cancelled.error?.code).toBe('FLOW_CANCELLED');
 expect(cancelled.actualAICalls).toBe(1);
 expect((await service.get(second.flowId)).status).toBe('running');
 expect(await service.cancel(first.flowId)).toEqual(cancelled);
 await service.cancel(second.flowId);
 expect(calls).toBe(2);
});

it('persists stream counters without text and retains the latest counters on cancellation',async()=>{
 const root=await mkdtemp(join(tmpdir(),'flow-progress-'));const now=new Date().toISOString();
 const gateway:AIGateway={complete:async(_request,options)=>{
  options?.onProgress?.({startedAt:now,firstByteAt:now,lastDataAt:now,doneAt:null,bytesReceived:50,contentCharacters:2,reasoningCharacters:9,finishReason:null});
  return new Promise<string>(()=>{});
 }};
 const service=await PromptFlowService.open({root,model:'offline',gateway});const initial=await service.start(flowInput());
 let run=await service.get(initial.flowId);
 for(let i=0;i<100&&!run.steps[0]?.streamProgress;i++){await new Promise(resolve=>setTimeout(resolve,5));run=await service.get(initial.flowId);}
 expect(run.steps[0]?.streamProgress).toMatchObject({bytesReceived:50,contentCharacters:2,reasoningCharacters:9});
 const cancelled=await service.cancel(initial.flowId);
 expect(cancelled.steps[0]?.streamProgress).toEqual(run.steps[0]?.streamProgress);
 expect(JSON.stringify(cancelled.steps[0]?.streamProgress)).not.toMatch(/content"|reasoning_content|system|user/);
});
