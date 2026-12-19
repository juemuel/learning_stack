import {it,expect,vi} from "vitest";
import {mkdtemp,readdir} from "node:fs/promises";import {tmpdir} from "node:os";import {join} from "node:path";
import {PromptFlowService} from "../../src/modules/prompts/prompt-flow-service.js";
import {flowExample} from "../../src/modules/prompts/prompt-flow-input.js";
import {createPromptSnapshot,DEVELOPMENT_PROMPTS,ACCEPTED_PROMPTS,contentHash} from "../../src/modules/prompts/prompt-bundle.js";
import {flowInput,recordingFlowGateway,waitForFlow,payloadForContext} from "./fixtures/prompt-flow-fixtures.js";
import {compilePromptRequest} from "../../src/modules/prompts/prompt-compiler.js";
vi.setConfig({testTimeout:20000});
async function setup(options:Parameters<typeof recordingFlowGateway>[0]={}){const root=await mkdtemp(join(tmpdir(),"flow-invariant-")),rec=recordingFlowGateway(options),service=await PromptFlowService.open({root,gateway:rec.gateway,model:"recorded"});return {root,rec,service};}
async function run(options:Parameters<typeof recordingFlowGateway>[0]={},overrides:any={}){const all=await setup(options),input=flowInput(overrides),initial=await all.service.start(input),finished=await waitForFlow(all.service,initial.flowId);return {...all,input,finished};}
it("accepted and development use unchanged same compiler and exactly five calls",async()=>{
 const {finished,rec}=await run({}, {promptBundle:structuredClone(ACCEPTED_PROMPTS)});expect(finished.status).toBe("succeeded");expect(rec.nodes).toHaveLength(5);
 expect(JSON.parse(rec.requests[4].user)).not.toHaveProperty("draftDiagnostics");expect(JSON.parse(rec.requests[4].user).originalRequest).toEqual(rec.requests[3]);
});
it("fixed symbolic branch calls six and preserves body/coverage/question identities",async()=>{
 const {finished,rec}=await run({symbolic:true});expect(finished.status).toBe("succeeded");expect(rec.nodes).toHaveLength(6);expect(rec.nodes[5]).toBe("activity-assessment");expect(finished.actualAICalls).toBe(6);
 const {finished:failed,rec:bad}=await run({symbolic:true,transform:(node,payload)=>{if(node==="activity-assessment")payload.activity.contentBlocks[0].paragraphs=["tampered body"];return payload;}});expect(failed.status).toBe("failed");expect(bad.nodes).toHaveLength(6);expect(failed.error!.message).toContain("preserved");expect(failed.steps.find(s=>s.templateStepId==="activity-final-gate")!.status).toBe("pending");
});
it("compat has three calls and materializes actual frozen source labels before outline",async()=>{
 const context={userBrief:"资料流程原创示例",references:[{label:"实际参考资料",content:"讲解例子小结"}],current:null};
 const {finished,rec,service}=await run({}, {flowKind:"compat-version",startNodeId:"learning-design",contextSource:"custom",startContext:context});expect(finished.status).toBe("succeeded");expect(rec.nodes).toEqual(["learning-design","course-outline","version-content"]);
 const decoded=await service.step(finished.flowId,finished.steps.find(s=>s.templateStepId==="decode:learning-design")!.stepId),material=await service.step(finished.flowId,finished.steps.find(s=>s.templateStepId==="learning-design-materialize")!.stepId);
 expect((decoded.output as any).grounding.userSources).toEqual(["untrusted-model-label"]);expect((material.output as any).grounding.userSources).toEqual(["实际参考资料"]);expect(material.outputHash).not.toBe(decoded.outputHash);expect(rec.requests[1].user).toContain("实际参考资料");expect(rec.requests[1].user).not.toContain("untrusted-model-label");expect(finished.validation.scope).toBe("one-version");
});
it.each(["wrapped","schema"])("compat %s design failure stops after one call",async(mode)=>{
 const {finished,rec}=await run({transform:(node,payload)=>node==="learning-design"?(mode==="wrapped"?{contract:payload}:{courseMode:"invalid"}):payload},{flowKind:"compat-version",startNodeId:"learning-design"});expect(finished.status).toBe("failed");expect(rec.nodes).toHaveLength(1);
});
it.each([["course-outline",4],["activity-plan",3],["activity-draft",2],["activity-editor",1],["activity-assessment",1]] as const)("adaptive start %s executes only %i real calls",async(startNodeId,calls)=>{
 const {finished,rec}=await run({}, {startNodeId});expect(finished.status).toBe("succeeded");expect(rec.nodes).toHaveLength(calls);expect(finished.actualAICalls).toBe(calls);expect(finished.steps.filter(s=>s.status==="seeded").length).toBeGreaterThan(0);
});
it.each([["course-outline",2],["version-content",1]] as const)("compat start %s executes %i calls",async(startNodeId,calls)=>{
 const {finished,rec}=await run({}, {startNodeId,flowKind:"compat-version"});expect(finished.status).toBe("succeeded");expect(rec.nodes).toHaveLength(calls);
});
it("repairable draft is diagnosed then editor repairs completionRule",async()=>{
 const {finished,rec,service}=await run({transform:(node,payload)=>{if(node==="activity-draft")delete payload.activity.completionRule;return payload;}});
 expect(finished.status).toBe("succeeded");expect(rec.nodes).toHaveLength(5);expect(JSON.parse(rec.requests[4].user).draftDiagnostics.ok).toBe(false);
 const diagnostics=await service.step(finished.flowId,finished.steps.find(s=>s.templateStepId==="draft-diagnostics")!.stepId);expect((diagnostics.output as any).warning).toContain("尚未合格");expect(diagnostics.record.status).toBe("succeeded");expect((diagnostics.gate as any).ok).toBe(false);
});
it.each([{value:null},{value:{}},{value:[]}])("unrepairable draft $value stops before editor",async({value})=>{
 const {finished,rec}=await run({transform:(node,payload)=>node==="activity-draft"?value:payload});expect(finished.status).toBe("failed");expect(rec.nodes).toHaveLength(4);
});
it("malformed JSON never recovers nested candidates and raw remains available",async()=>{
 const {service,rec}=await setup();const complete=rec.gateway.complete;rec.gateway.complete=async r=>{const raw=await complete(r);return rec.nodes.length===4?"narrative "+raw:raw;};const initial=await service.start(flowInput());const finished=await waitForFlow(service,initial.flowId);expect(finished.status).toBe("failed");expect(rec.nodes).toHaveLength(4);expect((await service.step(finished.flowId,finished.steps.find(s=>s.templateStepId==="ai:activity-draft")!.stepId)).raw).toContain("narrative");
});
it("final gate fails without retries and retains completed upstream output",async()=>{
 const {finished,rec,service}=await run({transform:(node,payload)=>{if(node==="activity-editor")payload.coveredGoals=["invalid coverage"];return payload;}});expect(finished.status).toBe("failed");expect(finished.validation.deterministic).toBe("failed");expect(rec.nodes).toHaveLength(5);expect((await service.step(finished.flowId,finished.steps[0].stepId)).raw).toContain("contract-marker");
});
it("working mapping changes actual downstream request and matches processing-preview output",async()=>{
 const {service,rec}=await setup();const input=flowInput();const op=input.transferBundle.steps["outline-input-transfer"].safeOps[0];op.source="flow.contract";op.pointer="/competencyGoal";const initial=await service.start(input),finished=await waitForFlow(service,initial.flowId);expect(finished.status).toBe("succeeded");
 const detail=await service.step(finished.flowId,finished.steps.find(s=>s.templateStepId==="outline-input-transfer")!.stepId),preview=await service.processingPreview({transferBundle:input.transferBundle,templateStepId:"outline-input-transfer",inputSource:"custom",input:detail.input});expect((detail.output as any).output).toEqual(preview.output);expect((detail.output as any).outputHash).toBe(preview.outputHash);expect(rec.requests[1].user).toContain("能计算复利终值并解释变化 contract-marker");expect(rec.requests[1].user).not.toContain("建立循序渐进的复利入门课程");
});
it("unknown selector counts remain null, generated out-of-range fails without lower calls",async()=>{
 const {service,rec}=await setup();const input=flowInput();input.transferBundle.steps["version-select"].safeOps[0].selector.value=99;const {clientRequestId,...previewInput}=input;const preview=await service.preview(previewInput);expect(preview.versionCount).toBe(null);expect(preview.slotCount).toBe(null);const initial=await service.start(input),finished=await waitForFlow(service,initial.flowId);expect(finished.status).toBe("failed");expect(rec.nodes).toHaveLength(2);expect(finished.error!.message).toContain("outside actual");
});
it("later slots require independent-seed and preserve dependencies without learner evidence",async()=>{
 const ctx=flowExample("activity-draft",createPromptSnapshot(DEVELOPMENT_PROMPTS));const second={...structuredClone(ctx.slot),slotId:"later-slot",order:1,dependsOn:[ctx.slot.slotId]};ctx.plan.slots.push(second);ctx.slot=second;
 const {service,rec,root}=await setup();const input=flowInput({startNodeId:"activity-draft",contextSource:"custom",startContext:ctx});input.transferBundle.steps["slot-select"].safeOps[0].selector.value=1;
 await expect(service.start(input)).rejects.toMatchObject({status:400});expect(await readdir(root)).toEqual([]);const initial=await service.start({...input,continuationMode:"independent-seed"}),finished=await waitForFlow(service,initial.flowId);expect(finished.status).toBe("succeeded");const sent=JSON.parse(rec.requests[0].user);expect(sent.slot.dependsOn).toEqual([ctx.plan.slots[0].slotId]);expect(sent.evidenceState).toBe("unknown");expect(sent.evidence).toEqual([]);expect(sent.history).toEqual([]);
});
it.each(["identity","plan-identity","slot","learning-design","known-evidence","assessment-false","empty-draft","seed-history-conflict"])("custom %s rejects before reservation",async(kind)=>{
 const {service,rec,root}=await setup();const ctx=flowExample("activity-draft",createPromptSnapshot(DEVELOPMENT_PROMPTS));let startNodeId:any="activity-draft",context:any=ctx;
 if(kind==="identity")ctx.identity.blueprintId="wrong";if(kind==="plan-identity")ctx.plan.identity.courseId="different";if(kind==="slot")ctx.slot={...ctx.slot,title:"different"};if(kind==="learning-design")ctx.learningDesign=structuredClone(ctx.learningDesign),ctx.learningDesign.competencyGoal+="different";if(kind==="known-evidence")ctx.evidenceState="known";
 if(kind==="assessment-false"){startNodeId="activity-assessment";context={originalRequest:compilePromptRequest("activity-draft",ctx,createPromptSnapshot(DEVELOPMENT_PROMPTS)),edited:payloadForContext(ctx)};}
 if(kind==="empty-draft"){startNodeId="activity-editor";context={originalRequest:compilePromptRequest("activity-draft",ctx,createPromptSnapshot(DEVELOPMENT_PROMPTS)),draft:{}};}
 const input=flowInput({startNodeId,contextSource:"custom",startContext:context,...(kind==="seed-history-conflict"?{seedHistory:{previousSummaries:["conflicting"],history:[]}}:{})});
 await expect(service.start(input)).rejects.toMatchObject({status:400});expect(rec.nodes).toEqual([]);expect(await readdir(root)).toEqual([]);
});
it.each(["unknown-pointer","unknown-op","unknown-target","extra-field","operation-order","extra-step"])("configuration %s is rejected with paths and zero calls",async(kind)=>{
 const {service,rec,root}=await setup();const input=flowInput(),ops=input.transferBundle.steps["outline-input-transfer"].safeOps;
 if(kind==="unknown-pointer")ops[0].pointer="/constructor";if(kind==="unknown-op")ops[0].op="execute";if(kind==="unknown-target")ops[0].target="identity";if(kind==="extra-field")ops[0].url="file:///x";if(kind==="operation-order")ops.reverse();if(kind==="extra-step")input.transferBundle.steps["activity-final-gate"]={label:"skip",safeOps:[]};
 await expect(service.start(input)).rejects.toMatchObject({status:400,message:expect.stringContaining("steps")});expect(rec.nodes).toEqual([]);expect(await readdir(root)).toEqual([]);
});
