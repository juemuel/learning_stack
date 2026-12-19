import {it,expect} from "vitest";import {mkdtemp,readdir} from "node:fs/promises";import {tmpdir} from "node:os";import {join} from "node:path";
import {PromptFlowService} from "../../src/modules/prompts/prompt-flow-service.js";import {flowExample} from "../../src/modules/prompts/prompt-flow-input.js";import {createPromptSnapshot,DEVELOPMENT_PROMPTS} from "../../src/modules/prompts/prompt-bundle.js";import {flowInput,recordingFlowGateway} from "./fixtures/prompt-flow-fixtures.js";
it.each(["outline-conflict","assessment-extra-field","original-request-extra-field"])("%s is rejected before durable reservation",async(kind)=>{
 const root=await mkdtemp(join(tmpdir(),"flow-preflight-")),rec=recordingFlowGateway(),service=await PromptFlowService.open({root,gateway:rec.gateway,model:"recorded"}),node:any=kind==="outline-conflict"?"course-outline":kind==="assessment-extra-field"?"activity-assessment":"activity-editor",context=flowExample(node,createPromptSnapshot(DEVELOPMENT_PROMPTS));
 if(kind==="outline-conflict")context.contract={...context.approvedContract,competencyGoal:"conflict"};if(kind==="assessment-extra-field")context.edited.extra="not a four-field payload";if(kind==="original-request-extra-field")context.originalRequest.endpoint="https://example.com";
 await expect(service.start(flowInput({startNodeId:node,contextSource:"custom",startContext:context}))).rejects.toMatchObject({status:400});expect(rec.nodes).toEqual([]);expect(await readdir(root)).toEqual([]);
});
it("pending/seeded step has a not-ready response instead of claiming durable corruption",async()=>{
 const root=await mkdtemp(join(tmpdir(),"flow-not-ready-"));const service=await PromptFlowService.open({root,gateway:{complete:async()=>new Promise<string>(()=>{})},model:"recorded"});const initial=await service.start(flowInput());
 await expect(service.step(initial.flowId,initial.steps.at(-1)!.stepId)).rejects.toMatchObject({status:404,code:"FLOW_STEP_NOT_READY"});
});
