import {it,expect,vi} from "vitest";
import {mkdtemp,readFile,writeFile,readdir} from "node:fs/promises";import {tmpdir} from "node:os";import {join} from "node:path";
import {PromptFlowService} from "../../src/modules/prompts/prompt-flow-service.js";
import {PromptFlowStore} from "../../src/modules/prompts/prompt-flow-store.js";
import {flowExample,prepareFlow} from "../../src/modules/prompts/prompt-flow-input.js";
import {initialFlowRun} from "../../src/modules/prompts/prompt-flow-executor.js";
import {createPromptSnapshot,DEVELOPMENT_PROMPTS,contentHash} from "../../src/modules/prompts/prompt-bundle.js";
import {flowInput,recordingFlowGateway,waitForFlow,payloadForContext} from "./fixtures/prompt-flow-fixtures.js";
vi.setConfig({testTimeout:20000});
async function setup(options:Parameters<typeof recordingFlowGateway>[0]={}){const root=await mkdtemp(join(tmpdir(),"flow-fault-")),rec=recordingFlowGateway(options),service=await PromptFlowService.open({root,gateway:rec.gateway,model:"recorded"});return {root,rec,service};}
it("GET sees committed checkpoints while an uncommitted callStarted detail is published",async()=>{
 const {service,rec}=await setup();const original=PromptFlowStore.prototype.writeDetail;let release!:()=>void,entered!:()=>void;const barrier=new Promise<void>(r=>release=r),seen=new Promise<void>(r=>entered=r);let delayed=false;
 const spy=vi.spyOn(PromptFlowStore.prototype,"writeDetail").mockImplementation(async function(detail){await original.call(this,detail);if(detail.callStarted&&!delayed){delayed=true;entered();await barrier;}});
 try{const initial=await service.start(flowInput());await seen;for(let i=0;i<20;i++){const run=await service.get(initial.flowId);expect(run.actualAICalls).toBe(0);expect(run.status).toBe("running");}expect(rec.nodes).toEqual([]);release();expect((await waitForFlow(service,initial.flowId)).status).toBe("succeeded");}finally{spy.mockRestore();release?.();}
});
it("raw persistence failure stops before decode and later AI",async()=>{
 const {service,rec}=await setup();const spy=vi.spyOn(PromptFlowStore.prototype,"raw").mockRejectedValueOnce(new Error("raw disk failure"));
 try{const initial=await service.start(flowInput());const run=await waitForFlow(service,initial.flowId);expect(run.status).toBe("failed");expect(rec.nodes).toHaveLength(1);expect(run.steps[1].status).toBe("pending");expect(run.actualAICalls).toBe(1);}finally{spy.mockRestore();}
});
it("reservation ledger failure leaves no published key and invokes no AI",async()=>{
 const {service,rec,root}=await setup();const spy=vi.spyOn(PromptFlowStore.prototype,"write").mockRejectedValueOnce(new Error("initial ledger disk failure"));
 try{await expect(service.start(flowInput())).rejects.toThrow("initial ledger disk failure");expect(rec.nodes).toEqual([]);expect(await readdir(join(root,"flows"))).not.toContain("reservations");}finally{spy.mockRestore();}
});
it.each(["snapshot","artifact","call-started"])("corrupt required %s fails closed",async(kind)=>{
 const {service,root}=await setup();const initial=await service.start(flowInput({startNodeId:"activity-editor"}));const run=await waitForFlow(service,initial.flowId),step=run.steps.find(s=>s.nodeId==="activity-editor")!;
 const file=kind==="snapshot"?join(root,"flows",run.flowId,"snapshot.json"):join(root,"flows",run.flowId,"steps",step.stepId+(kind==="artifact"?".json":".call-started.json"));
 const data=JSON.parse(await readFile(file,"utf8"));if(kind==="snapshot")data.prepared.seed.userBrief="tamper";if(kind==="artifact")data.output="tamper";if(kind==="call-started")data.request.user="tamper";await writeFile(file,JSON.stringify(data));await expect(service.get(run.flowId)).rejects.toMatchObject({code:"RECOVERY_REQUIRED"});
});
it("queued published reservation becomes interrupted on restart, without a single provider call",async()=>{
 const root=await mkdtemp(join(tmpdir(),"flow-queued-")),store=new PromptFlowStore(join(root,"flows"));const input=flowInput(),{clientRequestId,...rest}=input,p=prepareFlow(rest),executionHash=contentHash(p),flowId="flow-11111111-1111-4111-8111-111111111111",initial=initialFlowRun(flowId,p,"recorded",executionHash);
 await store.reserve(clientRequestId,{prepared:p,payloadHash:contentHash(input),executionHash},initial,true);let calls=0;const service=await PromptFlowService.open({root,gateway:{complete:async()=>{calls++;return "{}";}},model:"recorded"});expect((await service.get(flowId)).status).toBe("interrupted");expect((await service.start(input)).flowId).toBe(flowId);expect(calls).toBe(0);
});
it("absent seed history records explicit empty sources instead of claiming supplied history",async()=>{
 const {service}=await setup();const initial=await service.start(flowInput()),run=await waitForFlow(service,initial.flowId);
 const plan=await service.step(run.flowId,run.steps.find(s=>s.templateStepId==="plan-context-transfer")!.stepId),history=await service.step(run.flowId,run.steps.find(s=>s.templateStepId==="activity-context-transfer")!.stepId);
 expect((plan.output as any).changes[0].source).toBe("empty-summaries");expect((history.output as any).changes[0].source).toBe("empty-history");
});
it("safe normalization records only missing aiEnhanceFeedback=false and no answer/body repair",async()=>{
 const ctx=flowExample("activity-draft",createPromptSnapshot(DEVELOPMENT_PROMPTS));ctx.learningDesign.assessment.formats=["short-answer"];
 const payload=payloadForContext(ctx);payload.activity.questionBindings=[{bindingId:"b",questionId:"q",placement:"activity-end",required:true,order:0}];payload.activity.completionRule={type:"required-questions-correct"};
 payload.questions=[{id:"q",type:"short-answer",prompt:"100元年利率10%，两年FV？仅数字。",feedback:{correct:"121",incorrect:"复习计息步骤"},knowledgePointIds:[],reviewable:true,accepted:{normalize:"trim",values:["121"]}}];
 const {service,rec}=await setup({transform:node=>structuredClone(payload)});const input=flowInput({startNodeId:"activity-editor",contextSource:"custom",startContext:{originalRequest:(await import("../../src/modules/prompts/prompt-compiler.js")).compilePromptRequest("activity-draft",ctx,createPromptSnapshot(DEVELOPMENT_PROMPTS)),draft:payload}});
 const initial=await service.start(input),run=await waitForFlow(service,initial.flowId);expect(run.status).toBe("succeeded");expect(rec.nodes).toHaveLength(1);
 const normalized=await service.step(run.flowId,run.steps.find(s=>s.templateStepId==="activity-normalize")!.stepId);expect(normalized.normalization).toEqual([{path:"questions[0].aiEnhanceFeedback",from:"missing",to:false}]);const restored:any=structuredClone(normalized.output);delete restored.questions[0].aiEnhanceFeedback;expect(restored).toEqual(payload);expect(normalized.outputHash).not.toBe(contentHash(payload));
});
it.each(["coverage","question-id"])("assessment cannot change %s",async(kind)=>{
 const {service,rec}=await setup({symbolic:true,transform:(node,payload)=>{if(node==="activity-assessment"){if(kind==="coverage")payload.coveredGoals=["changed"];else payload.questions=[{id:"new-id"}];}return payload;}});
 const initial=await service.start(flowInput()),run=await waitForFlow(service,initial.flowId);expect(run.status).toBe("failed");expect(rec.nodes).toHaveLength(6);expect(run.error!.message).toContain("preserved");
});
