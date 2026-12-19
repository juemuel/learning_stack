import { it,expect,vi } from "vitest";
import { mkdtemp,readdir,readFile,writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PromptFlowService } from "../../src/modules/prompts/prompt-flow-service.js";
import { PromptFlowStore } from "../../src/modules/prompts/prompt-flow-store.js";
import { rawHash } from "../../src/modules/prompts/prompt-store.js";
import { flowInput,recordingFlowGateway,waitForFlow } from "./fixtures/prompt-flow-fixtures.js";
async function setup(){const root=await mkdtemp(join(tmpdir(),"flow-store-")),recording=recordingFlowGateway(),service=await PromptFlowService.open({root,gateway:recording.gateway,model:"recorded"});return {root,recording,service};}
it("same-key concurrent submissions share one run and reject different body; provider-off replays",async()=>{
 const {root,recording,service}=await setup();const input=flowInput();const [a,b]=await Promise.all([service.start(input),service.start(input)]);expect(a.flowId).toBe(b.flowId);const run=await waitForFlow(service,a.flowId);expect(recording.nodes).toHaveLength(5);
 await expect(service.start({...input,continuationMode:"independent-seed"})).rejects.toMatchObject({status:409,code:"FLOW_KEY_REUSED"});
 const off=await PromptFlowService.open({root,gateway:null,model:null});expect((await off.start(input)).flowId).toBe(run.flowId);expect(recording.nodes).toHaveLength(5);
});
it("freezes caller configuration and original request before an await",async()=>{
 const root=await mkdtemp(join(tmpdir(),"flow-frozen-")),recording=recordingFlowGateway();let release!:()=>void;const barrier=new Promise<void>(r=>release=r);let reached!:()=>void;const started=new Promise<void>(r=>reached=r);
 const service=await PromptFlowService.open({root,gateway:{complete:async r=>{if(recording.nodes.length===0){reached();await barrier;}return recording.gateway.complete(r);}},model:"recorded"});const input=flowInput();const start=service.start(input);input.promptBundle.texts["activity-editor.system.guidance"]="MUTATED";input.transferBundle.steps["version-select"].safeOps[0].selector.value=99;
 const run=await start;await started;const ws=await service.workspace();const changed=structuredClone(ws.active.bundle);changed.steps["outline-input-transfer"].label="changed active";const saved=await service.saveDraft({expectedDraftRevisionId:null,bundle:changed});await service.activate({expectedDraftRevisionId:saved.draft!.revisionId,expectedActiveRevisionId:saved.active.revisionId});release();
 const finished=await waitForFlow(service,run.flowId);expect(finished.status).toBe("succeeded");expect(recording.requests[4].system).not.toBe("MUTATED");const editor=JSON.parse(recording.requests[4].user);expect(editor.originalRequest).toEqual(recording.requests[3]);expect(finished.transferHash).toBe(ws.active.transferHash);
});
it("persist-before-call failure prevents provider invocation",async()=>{
 const {recording,service}=await setup();const fault=vi.spyOn(PromptFlowStore.prototype,"callStarted").mockRejectedValueOnce(new Error("call-started storage fault"));try{const initial=await service.start(flowInput());const run=await waitForFlow(service,initial.flowId);expect(run.status).toBe("failed");expect(run.actualAICalls).toBe(0);expect(recording.nodes).toEqual([]);}finally{fault.mockRestore();}
});
it("strict raw bytes and committed artifacts are preserved; corruption fails closed",async()=>{
 const {root,recording,service}=await setup();const original=recording.gateway.complete;recording.gateway.complete=async r=>"\uFEFF `\`\`json\n"+await original(r)+"\n\`\`\` ";
 const initial=await service.start(flowInput());const run=await waitForFlow(service,initial.flowId);expect(run.status).toBe("succeeded");const first=run.steps[0],detail=await service.step(run.flowId,first.stepId);expect(detail.raw).toMatch(/^\uFEFF/);expect(detail.responseHash).toBe(rawHash(detail.raw!));
 const rawFile=join(root,"flows",run.flowId,"steps",first.stepId+".raw.txt");expect(await readFile(rawFile,"utf8")).toBe(detail.raw);await writeFile(rawFile,"tampered");await expect(service.get(run.flowId)).rejects.toMatchObject({status:409,code:"RECOVERY_REQUIRED"});
});
it("recovers partial durable call/raw before checkpoint as interrupted without provider resume",async()=>{
 const {root,service}=await setup();const store=new PromptFlowStore(join(root,"flows"));let release!:()=>void;const blocked=await PromptFlowService.open({root,gateway:{complete:async()=>new Promise<string>(r=>release=()=>r("{}"))},model:"recorded"});const initial=await blocked.start(flowInput());
 let run=await blocked.get(initial.flowId);for(let i=0;i<100&&run.actualAICalls===0;i++){await new Promise(r=>setTimeout(r,5));run=await blocked.get(initial.flowId);}
 const step=run.steps[0];const ledger=JSON.parse(await readFile(join(root,"flows",run.flowId,"run.json"),"utf8"));ledger.steps[0].requestHash=null;ledger.actualAICalls=0;ledger.steps[0].callStarted=null;delete ledger.ledgerHash;await store.write(ledger);
 await store.raw(run.flowId,step.stepId," original partial raw ");
 let calls=0;const recovered=await PromptFlowService.open({root,gateway:{complete:async()=>{calls++;return "{}";}},model:"recorded"});
 const interrupted=await recovered.get(initial.flowId);expect(interrupted.status).toBe("interrupted");expect(interrupted.actualAICalls).toBe(1);expect(calls).toBe(0);expect((await recovered.step(run.flowId,step.stepId)).raw).toBe(" original partial raw ");
});
it("default config reads write nothing; CAS, immutable history and restore only draft",async()=>{
 const {root,service}=await setup();const first=await service.workspace();expect(await readdir(root)).toEqual([]);const bundle=structuredClone(first.active.bundle);bundle.steps["outline-input-transfer"].label="first";
 const draft=await service.saveDraft({bundle,expectedDraftRevisionId:null});await expect(service.saveDraft({bundle,expectedDraftRevisionId:null})).rejects.toMatchObject({status:409});const enabled=await service.activate({expectedDraftRevisionId:draft.draft!.revisionId,expectedActiveRevisionId:first.active.revisionId});expect(enabled.active.bundle.steps["outline-input-transfer"].label).toBe("first");
 const restored=await service.restore({expectedDraftRevisionId:draft.draft!.revisionId,revisionId:"builtin-flow-default"});expect(restored.active.transferHash).toBe(enabled.active.transferHash);expect(restored.draft!.transferHash).toBe(first.defaults.transferHash);expect((await readdir(join(root,"flow-config","revisions"))).filter(f=>f.endsWith(".json"))).toHaveLength(2);
});
