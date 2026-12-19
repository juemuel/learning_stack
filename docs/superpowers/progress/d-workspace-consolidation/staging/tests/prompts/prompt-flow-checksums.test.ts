import {it,expect} from "vitest";import {mkdtemp,readFile,writeFile} from "node:fs/promises";import {tmpdir} from "node:os";import {join} from "node:path";
import {PromptFlowService} from "../../src/modules/prompts/prompt-flow-service.js";import {flowInput,recordingFlowGateway,waitForFlow} from "./fixtures/prompt-flow-fixtures.js";
it.each(["ledger-metadata","gate-metadata"])("corrupt %s fails closed even when payload hashes remain intact",async(kind)=>{
 const root=await mkdtemp(join(tmpdir(),"flow-checksum-")),rec=recordingFlowGateway(),service=await PromptFlowService.open({root,gateway:rec.gateway,model:"recorded"});const initial=await service.start(flowInput({startNodeId:"activity-editor"})),run=await waitForFlow(service,initial.flowId),gate=run.steps.at(-1)!;
 const file=kind==="ledger-metadata"?join(root,"flows",run.flowId,"run.json"):join(root,"flows",run.flowId,"steps",gate.stepId+".json"),json=JSON.parse(await readFile(file,"utf8"));
 if(kind==="ledger-metadata")json.validation.deterministic="failed";else json.gate.ok=false;
 await writeFile(file,JSON.stringify(json));await expect(service.get(run.flowId)).rejects.toMatchObject({status:409,code:"RECOVERY_REQUIRED"});
});
