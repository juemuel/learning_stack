import { it,expect } from "vitest";
import Fastify from "fastify";
import {mkdtemp,readdir} from "node:fs/promises";
import {join} from "node:path";import {tmpdir} from "node:os";
import {PromptFlowService} from "../../src/modules/prompts/prompt-flow-service.js";
import {registerPromptFlowRoutes} from "../../src/modules/prompts/prompt-flow-routes.js";
import {flowInput,recordingFlowGateway,waitForFlow} from "./fixtures/prompt-flow-fixtures.js";
it("exposes real flow/config/processing HTTP with 202 and strict errors",async()=>{
 const root=await mkdtemp(join(tmpdir(),"flow-http-")),rec=recordingFlowGateway(),service=await PromptFlowService.open({root,gateway:rec.gateway,model:"recorded"}),app=Fastify();await registerPromptFlowRoutes(app,service);
 try{const workspace=await app.inject({method:"GET",url:"/api/prompt-workbench/flow-workspace"});expect(workspace.statusCode).toBe(200);expect(await readdir(root)).toEqual([]);
 const input=flowInput(),{clientRequestId,...preview}=input;expect((await app.inject({method:"POST",url:"/api/prompt-workbench/flow-preview",payload:preview})).statusCode).toBe(200);expect(rec.nodes).toEqual([]);
 const bad=await app.inject({method:"POST",url:"/api/prompt-workbench/flows",payload:{...input,resume:true}});expect(bad.statusCode).toBe(400);expect(bad.json()).toMatchObject({code:expect.any(String),message:expect.any(String)});
 const response=await app.inject({method:"POST",url:"/api/prompt-workbench/flows",payload:input});expect(response.statusCode).toBe(202);const run=await waitForFlow(service,response.json().flowId);expect(run.status).toBe("succeeded");expect((await app.inject({method:"GET",url:"/api/prompt-workbench/flows/"+run.flowId})).json().actualAICalls).toBe(5);
 expect((await app.inject({method:"GET",url:"/api/prompt-workbench/flows/"+run.flowId+"/steps/"+run.steps[0].stepId})).json().raw).toContain("contract-marker");
 expect((await app.inject({method:"GET",url:"/api/prompt-workbench/flows/"+run.flowId+"/steps/"+run.flowId+"-step-999"})).statusCode).toBe(404);
 const proc=await app.inject({method:"POST",url:"/api/prompt-workbench/flow-processing-preview",payload:{transferBundle:input.transferBundle,templateStepId:"outline-input-transfer",inputSource:"custom",input:{seed:{userBrief:"real",references:[]}}}});expect(proc.statusCode).toBe(200);expect(proc.json().output).toEqual({userBrief:"real",references:[]});expect(rec.nodes).toHaveLength(5);
 const saved=await app.inject({method:"PUT",url:"/api/prompt-workbench/flow-config/draft",payload:{bundle:input.transferBundle,expectedDraftRevisionId:null}});expect(saved.statusCode).toBe(200);
 const active=await app.inject({method:"POST",url:"/api/prompt-workbench/flow-config/activate",payload:{expectedDraftRevisionId:saved.json().draft.revisionId,expectedActiveRevisionId:saved.json().active.revisionId}});expect(active.statusCode).toBe(200);
 expect((await app.inject({method:"POST",url:"/api/prompt-workbench/flow-config/restore",payload:{expectedDraftRevisionId:saved.json().draft.revisionId,revisionId:"builtin-flow-default"}})).statusCode).toBe(200);
 }finally{await app.close();}
});
