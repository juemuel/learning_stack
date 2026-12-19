import {afterEach,expect,it,vi} from "vitest";
import {mkdtemp,readFile,readdir} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {PromptFlowService} from "../../src/modules/prompts/prompt-flow-service.js";
import {WorkbenchCandidateService} from "../../src/modules/prompts/workbench-candidate-service.js";
import {recordingFlowGateway,flowInput,waitForFlow} from "./fixtures/prompt-flow-fixtures.js";

const fault=vi.hoisted(()=>({kind:"adaptive",remaining:0,code:"EPERM",calls:0}));
vi.mock("node:fs/promises",async(importOriginal)=>{
 const actual=await importOriginal<typeof import("node:fs/promises")>();
 return {...actual,rename:async(from:Parameters<typeof actual.rename>[0],to:Parameters<typeof actual.rename>[1])=>{
  const path=String(from).replaceAll("\\","/");
  if(path.includes("/candidates/staging/")&&path.match(new RegExp("/"+fault.kind+"/wc[0-9a-f]+$"))){
   fault.calls++;
   if(fault.remaining>0){fault.remaining--;throw Object.assign(new Error("simulated directory lock"),{code:fault.code});}
  }
  return actual.rename(from,to);
 }};
});
afterEach(()=>{fault.remaining=0;fault.calls=0;fault.code="EPERM";});
async function fixture(){
 const root=await mkdtemp(join(tmpdir(),"candidate-rename-")),recording=recordingFlowGateway();
 const flows=await PromptFlowService.open({root:join(root,"prompt-workbench"),gateway:recording.gateway,model:"test"});
 const service=new WorkbenchCandidateService({runtimeRoot:root,flows});
 const run=await flows.start(flowInput({contextSource:"custom",startContext:{courseId:"user-course",draftRevision:0,seed:{seed:"我想学习一个新主题",references:[],source:"user"}}}));
 expect((await waitForFlow(flows,run.flowId)).status).toBe("succeeded");
 const candidate=await service.candidate(run.flowId);
 return {root,recording,flows,service,run,candidate,request:{clientRequestId:"locked-directory",title:"恢复发布",expectedOutputHash:candidate.outputHash}};
}
it.each(["adaptive","syllabus"])("retries a transient EPERM at %s promotion without regenerating",async(kind)=>{
 const f=await fixture();fault.kind=kind;fault.remaining=1;
 const result=await f.service.publish(f.run.flowId,f.request);
 expect(fault.calls).toBe(2);expect(f.recording.nodes).toHaveLength(5);
 expect(await f.service.publish(f.run.flowId,f.request)).toEqual(result);
 expect((await f.service.store.pending()).length).toBe(0);
});
it("preserves the staged candidate after retry exhaustion and recovers the same reservation",async()=>{
 const f=await fixture();fault.kind="adaptive";fault.remaining=20;
 await expect(f.service.publish(f.run.flowId,f.request)).rejects.toMatchObject({code:"PUBLICATION_STATUS_UNKNOWN"});
 expect(fault.calls).toBe(5);
 const [reservation]=await f.service.store.pending();
 expect(await readdir(join(f.service.store.root,"staging",reservation.keyHash,"adaptive"))).toEqual([reservation.courseId]);
 await expect(readFile(join(f.root,"syllabus",reservation.courseId,"course.json"))).rejects.toMatchObject({code:"ENOENT"});
 fault.remaining=0;
 const result=await f.service.publish(f.run.flowId,f.request);
 expect(result.courseId).toBe(reservation.courseId);expect(f.recording.nodes).toHaveLength(5);
 expect(await f.service.publish(f.run.flowId,f.request)).toEqual(result);
});
it("does not retry a non-lock error",async()=>{
 const f=await fixture();fault.kind="adaptive";fault.remaining=1;fault.code="EINVAL";
 await expect(f.service.publish(f.run.flowId,f.request)).rejects.toMatchObject({code:"PUBLICATION_STATUS_UNKNOWN"});
 expect(fault.calls).toBe(1);expect(f.recording.nodes).toHaveLength(5);
});
