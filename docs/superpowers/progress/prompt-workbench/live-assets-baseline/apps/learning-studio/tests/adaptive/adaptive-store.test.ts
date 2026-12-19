import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { AdaptiveStore } from "../../src/modules/adaptive/adaptive-store.js";
import { CourseLock } from "../../src/modules/authoring/course-lock.js";
import type { ActivitySnapshot, VersionTeachingPlan, CompletionArchive } from "../../src/shared/adaptive-contracts.js";
const roots: string[] = [];
afterEach(async () => { await Promise.all(roots.map(root => rm(root, { recursive:true, force:true }))); roots.length = 0; });
const identity = { courseId:"course-one", syllabusRevisionId:"syl-abc", blueprintId:"v1", learnerId:"default" as const };
async function setup() {
  const root = await mkdtemp(join(tmpdir(), "adaptive-store-")); roots.push(root);
  return { root, store: new AdaptiveStore(root), lock:new CourseLock() };
}
it("pending_unique_and_content_isolated", async () => {
  const {store,lock} = await setup();
  const first = await lock.withLock(identity.courseId, () => store.ensurePending(identity));
  const replay = await lock.withLock(identity.courseId, () => store.ensurePending(identity));
  expect(replay.created).toBe(false);
  expect(replay.run.runId).toBe(first.run.runId);
  expect(replay.session.sessionId).toBe(first.session.sessionId);
  expect(first.session.startedAt).toBeNull();
  expect(first.run.state).toBe("pending");
  for (const otherIdentity of [{...identity,blueprintId:"v2"}, {...identity,syllabusRevisionId:"syl-def"}]) {
    const other = await lock.withLock(identity.courseId, () => store.ensurePending(otherIdentity));
    expect(other.run.runId).not.toBe(first.run.runId);
    expect(other.session.sessionId).not.toBe(first.session.sessionId);
  }
  expect(await store.readRun(first.run.runId)).toEqual(first.run);
  expect(await store.readSession(first.session.sessionId)).toEqual(first.session);
  await expect(store.saveRun({...first.run,blueprintId:"v2"})).rejects.toThrow();
  await expect(store.saveSession({...first.session,runId:"run-"+"a".repeat(16)})).rejects.toThrow();
  await expect(store.ensurePending({...identity,courseId:"../escape"})).rejects.toThrow();
});
it("immutable_candidate binds source identity and rejects changed bytes or corrupt SHA", async () => {
  const {store,root} = await setup();
  const {run,session} = await store.ensurePending(identity);
  const other = await store.ensurePending({...identity,blueprintId:"v2"});
  const candidate:ActivitySnapshot = {
    activitySnapshotId:"act-snap-"+"1".repeat(16), identity, runId:run.runId,planId:"plan-"+"2".repeat(16),
    slotId:"a1",activity:{id:"a1",title:"Read",kind:"reading",purpose:"Learn",contentBlocks:[{type:"prose",blockId:"b1",paragraphs:["Original"]}],questionBindings:[],completionRule:{type:"content-read"}},
    questions:[],coveredGoals:["goal"],teachingSummary:"Summary",
    provenance:{jobId:"adapt-job-"+"3".repeat(16),inputHash:"4".repeat(64),strategy:"test-fake",generatedAt:"2026-10-08T00:00:00.000Z",validation:{gateVersion:"v1",structural:"passed",semantic:"not-run",checkedAt:"2026-10-08T00:00:00.000Z"}}
  };
  await store.writeActivityCandidate(candidate);
  await store.writeActivityCandidate(candidate);
  expect(await store.readActivity(run.runId,candidate.activitySnapshotId)).toEqual(candidate);
  await expect(store.readActivity(other.run.runId,candidate.activitySnapshotId)).rejects.toThrow();
  await expect(store.writeActivityCandidate({...candidate,teachingSummary:"Changed"})).rejects.toThrow();
  await expect(store.writeActivityCandidate({...candidate,activitySnapshotId:"act-snap-"+"5".repeat(16),identity:{...identity,blueprintId:"v2"}})).rejects.toThrow();
  const dir=join(root,"adaptive",identity.courseId,identity.syllabusRevisionId,identity.blueprintId,run.runId,"activities",candidate.activitySnapshotId);
  const content = await readFile(join(dir,"content.json"),"utf8");
  await writeFile(join(dir,"content.json"),content.replace("Original","Corrupted"));
  await expect(store.readActivity(run.runId,candidate.activitySnapshotId)).rejects.toThrow();
  await expect(store.writeActivityCandidate(candidate)).rejects.toThrow();
  const plan:VersionTeachingPlan={planId:candidate.planId,identity,slots:[{slotId:"a1",order:0,title:"Read",goal:"goal",dependsOn:[],requiredCoverage:["goal"],requiredSections:[]}],requiredCoverage:["goal"],inputHash:"a".repeat(64),generatedAt:"2026-10-08T00:00:00.000Z"};
  await store.writePlan(run.runId,plan);
  expect(await store.readPlan(run.runId)).toEqual(plan);
  await expect(store.writePlan(run.runId,{...plan,requiredCoverage:["other"]})).rejects.toThrow();
  const archive:CompletionArchive={...identity,archiveId:"archive-"+"6".repeat(16),runId:run.runId,sessionId:session.sessionId,planId:plan.planId,activityRefs:[],coveredGoals:["goal"],attemptIds:[],endedAt:"2026-10-08T00:00:00.000Z"};
  await store.writeArchive(archive);
  expect(await store.readArchive(run.runId,archive.archiveId)).toEqual(archive);
  await expect(store.writeArchive({...archive,coveredGoals:[]})).rejects.toThrow();
});

const stageMetadata = { phase: "draft" as const, inputHash: "a".repeat(64), requestHash: "b".repeat(64), pipelineVersion: "adaptive-ai-editor-v1" as const };
const diagnosticJob = "adapt-job-" + "a".repeat(16);
it("preserves separate draft and final raw hashes with legacy final normalization paths", async () => {
  const { root, store } = await setup();
  const dir = join(root, "adaptive-diagnostics", diagnosticJob);
  await store.captureRaw(diagnosticJob, 1, "草稿", stageMetadata);
  await expect(store.captureNormalization(diagnosticJob, 1, [])).rejects.toThrow();
  await store.captureRaw(diagnosticJob, 1, "最终", { ...stageMetadata, phase: "final", requestHash: "c".repeat(64) });
  for (const [stem, raw, phase, requestHash] of [["1.draft", "草稿", "draft", "b".repeat(64)], ["1", "最终", "final", "c".repeat(64)]]) {
    expect(await readFile(join(dir, stem + ".txt"), "utf8")).toBe(raw);
    const metadata = JSON.parse(await readFile(join(dir, stem + ".json"), "utf8"));
    expect(metadata).toMatchObject({ jobId: diagnosticJob, attemptNo: 1, phase, inputHash: stageMetadata.inputHash, requestHash, pipelineVersion: stageMetadata.pipelineVersion, rawHash: (await import("node:crypto")).createHash("sha256").update(raw!).digest("hex"), truncated: false });
    expect(metadata.requestHash).not.toBe(metadata.inputHash);
  }
  await store.captureNormalization(diagnosticJob, 1, [{ path: "questions[0].aiEnhanceFeedback", from: "missing", to: false }]);
  expect(JSON.parse(await readFile(join(dir, "1.normalization.json"), "utf8")).changes).toHaveLength(1);
  await store.captureRaw(diagnosticJob, 2, "legacy");
  expect(JSON.parse(await readFile(join(dir, "2.json"), "utf8"))).toEqual({ truncated: false, originalBytes: 6, savedBytes: 6 });
});
it.each(["draft", "final"] as const)("rejects repeated %s capture and orphan metadata without overwriting", async phase => {
  const { root, store } = await setup();
  const metadata = { ...stageMetadata, phase };
  const dir = join(root, "adaptive-diagnostics", diagnosticJob);
  const stem = phase === "draft" ? "1.draft" : "1";
  await store.captureRaw(diagnosticJob, 1, "original", metadata);
  const audit = await readFile(join(dir, stem + ".json"), "utf8");
  await expect(store.captureRaw(diagnosticJob, 1, "replacement", metadata)).rejects.toThrow();
  expect(await readFile(join(dir, stem + ".txt"), "utf8")).toBe("original");
  expect(await readFile(join(dir, stem + ".json"), "utf8")).toBe(audit);
  await rm(join(dir, stem + ".txt"));
  await expect(store.captureRaw(diagnosticJob, 1, "orphan replacement", metadata)).rejects.toThrow();
  expect(await readFile(join(dir, stem + ".json"), "utf8")).toBe(audit);
});
it.each([
  { phase: "../final" }, { phase: "unknown" }, { requestHash: "a" }, { inputHash: "g".repeat(64) }, { requestHash: "A".repeat(64) }, { pipelineVersion: "other" }
])("rejects invalid stage diagnostics %j before writing", async invalid => {
  const { root, store } = await setup();
  await expect(store.captureRaw(diagnosticJob, 1, "raw", { ...stageMetadata, ...invalid } as typeof stageMetadata)).rejects.toThrow();
  await expect(readFile(join(root, "adaptive-diagnostics", diagnosticJob, "1.txt"))).rejects.toMatchObject({ code: "ENOENT" });
});
it.each(["draft", "final"] as const)("preserves complete UTF-8 prefix and fails closed for oversized %s", async phase => {
  const { root, store } = await setup();
  const raw = "x".repeat(1024 * 1024 - 1) + "你好";
  await expect(store.captureRaw(diagnosticJob, 1, raw, { ...stageMetadata, phase })).rejects.toThrow("RAW_RESPONSE_TOO_LARGE");
  const dir = join(root, "adaptive-diagnostics", diagnosticJob);
  const stem = phase === "draft" ? "1.draft" : "1";
  const saved = await readFile(join(dir, stem + ".txt"));
  expect(saved.toString("utf8")).toBe("x".repeat(1024 * 1024 - 1));
  expect(JSON.parse(await readFile(join(dir, stem + ".json"), "utf8"))).toMatchObject({ phase, truncated: true, originalBytes: 1024 * 1024 + 5, savedBytes: 1024 * 1024 - 1, rawHash: (await import("node:crypto")).createHash("sha256").update(saved).digest("hex") });
});

it("v2 diagnostics preserve three separate immutable phase records and final-only normalization", async () => {
  const { root, store } = await setup();
  const dir = join(root, "adaptive-diagnostics", diagnosticJob);
  for (const phase of ["draft", "editor", "final"] as const) {
    const metadata = { ...stageMetadata, phase, pipelineVersion: "adaptive-ai-assessment-v2" } as unknown as Parameters<AdaptiveStore["captureRaw"]>[3];
    await store.captureRaw(diagnosticJob, 1, phase, metadata);
    const stem = phase === "final" ? "1" : "1." + phase;
    expect(await readFile(join(dir, stem + ".txt"), "utf8")).toBe(phase);
    expect(JSON.parse(await readFile(join(dir, stem + ".json"), "utf8"))).toMatchObject({ phase, pipelineVersion: "adaptive-ai-assessment-v2", inputHash: stageMetadata.inputHash, requestHash: stageMetadata.requestHash, rawHash: (await import("node:crypto")).createHash("sha256").update(phase).digest("hex") });
    await expect(store.captureRaw(diagnosticJob, 1, "replacement", metadata)).rejects.toThrow();
    expect(await readFile(join(dir, stem + ".txt"), "utf8")).toBe(phase);
    if (phase !== "final") await expect(store.captureNormalization(diagnosticJob, 1, [])).rejects.toThrow("normalization requires preserved raw response");
  }
  await store.captureNormalization(diagnosticJob, 1, [{ path: "questions[0].aiEnhanceFeedback", from: "missing", to: false }]);
  expect(JSON.parse(await readFile(join(dir, "1.normalization.json"), "utf8")).changes).toHaveLength(1);
});

it("legacy v1 editor metadata stays invalid", async () => {
  const { store, root } = await setup();
  const metadata = { ...stageMetadata, phase: "editor" } as unknown as Parameters<AdaptiveStore["captureRaw"]>[3];
  await expect(store.captureRaw(diagnosticJob, 1, "editor", metadata)).rejects.toThrow("invalid diagnostic metadata");
  await expect(readFile(join(root, "adaptive-diagnostics", diagnosticJob, "1.editor.txt"))).rejects.toMatchObject({ code: "ENOENT" });
});
