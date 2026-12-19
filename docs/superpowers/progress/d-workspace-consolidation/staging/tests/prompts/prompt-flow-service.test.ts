import { it, expect } from "vitest";
import { mkdtemp, readdir } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { PromptFlowService } from "../../src/modules/prompts/prompt-flow-service.js";
import { recordingFlowGateway, flowInput, waitForFlow } from "./fixtures/prompt-flow-fixtures.js";
it("runs five fixed AI calls with real upstream inputs and a skipped assessment",async()=>{
 const recording=recordingFlowGateway();const root=await mkdtemp(join(tmpdir(),"flow-"));
 const service=await PromptFlowService.open({root,gateway:recording.gateway,model:"recorded"});
 const input=flowInput();const {clientRequestId,...previewInput}=input;const preview=await service.preview(previewInput);
 expect(preview.versionCount).toBe(null);expect(preview.slotCount).toBe(null);expect(preview.minAICalls).toBe(5);expect(preview.maxAICalls).toBe(6);
 const initial=await service.start(input);const run=await waitForFlow(service,initial.flowId);
 expect(run.status).toBe("succeeded");expect(run.actualAICalls).toBe(5);expect(recording.nodes).toEqual(["course-contract","course-outline","activity-plan","activity-draft","activity-editor"]);
 expect(run.steps.find(s=>s.templateStepId==="ai:activity-assessment")?.status).toBe("skipped");
 expect(run.validation).toMatchObject({scope:"single-activity",structural:"passed",deterministic:"passed",semantic:"not-run"});
 expect(recording.requests[1].user).toContain("contract-marker");expect(recording.requests[2].user).toContain("outline-marker");expect(recording.requests[3].user).toContain("plan-marker");expect(recording.requests[4].user).toContain("draft-marker");
 const step=run.steps.find(s=>s.templateStepId==="ai:activity-draft")!;
 expect((await service.step(run.flowId,step.stepId)).raw).toContain("draft-marker");
});
it("keeps a default workspace read-only and rejects bad configuration before reservation",async()=>{
 const root=await mkdtemp(join(tmpdir(),"flow-"));const recording=recordingFlowGateway();const service=await PromptFlowService.open({root,gateway:recording.gateway,model:"recorded"});
 const workspace=await service.workspace();expect(workspace.active.transferHash).toBe(workspace.defaults.transferHash);expect(await readdir(root)).toEqual([]);
 const input=flowInput();(input.transferBundle.steps["outline-input-transfer"].safeOps[0] as any).pointer="/__proto__";
 await expect(service.start(input)).rejects.toMatchObject({status:400});expect(recording.nodes).toEqual([]);expect(await readdir(root)).toEqual([]);
});
