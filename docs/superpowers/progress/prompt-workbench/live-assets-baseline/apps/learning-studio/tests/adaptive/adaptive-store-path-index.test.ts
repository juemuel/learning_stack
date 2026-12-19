import * as fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { AdaptiveStore } from "../../src/modules/adaptive/adaptive-store.js";
import type { AdaptiveJob } from "../../src/modules/adaptive/adaptive-server-contracts.js";
vi.mock("node:fs/promises", async importOriginal => { const actual = await importOriginal<typeof import("node:fs/promises")>(); return { ...actual, readdir: vi.fn(actual.readdir) }; });
const roots: string[] = [];
afterEach(async () => { vi.restoreAllMocks(); await Promise.all(roots.splice(0).map(root => fs.rm(root, { recursive: true, force: true }))); });
const identity = { courseId: "course-one", syllabusRevisionId: "syl-abc", blueprintId: "v1", learnerId: "default" as const };
async function setup() {
 const root = await fs.mkdtemp(join(tmpdir(), "adaptive-paths-")); roots.push(root);
 const store = new AdaptiveStore(root), other = new AdaptiveStore(root);
 const pending = await store.ensurePending(identity);
 const dir = join(root, "adaptive", identity.courseId, identity.syllabusRevisionId, identity.blueprintId, pending.run.runId);
 const job: AdaptiveJob = { jobId: "adapt-job-" + "a".repeat(16), identity, runId: pending.run.runId, kind: "plan", slotId: null, inputHash: "b".repeat(64), status: "queued", attemptNo: 1, candidateSnapshotId: null, candidatePlanId: "plan-" + "c".repeat(16), errorCode: null, retryKeys: [], createdAt: "2026-10-08T00:00:00.000Z" };
 await store.saveJob(job);
 return { root, dir, store, other, job, ...pending };
}
it("repeated targeted reads avoid filesystem directory enumeration while returning real records", async () => {
 const { store, run, session, job } = await setup();
 await store.readRun(run.runId); await store.readSession(session.sessionId); await store.readJob(job.jobId);
 const reads = vi.mocked(fs.readdir); reads.mockClear();
 for (let i = 0; i < 3; i++) {
  expect((await store.readRun(run.runId))?.state).toBe("pending");
  expect((await store.readSession(session.sessionId))?.attempts).toEqual([]);
  expect((await store.readJob(job.jobId))?.status).toBe("queued");
 }
 expect(reads.mock.calls).toHaveLength(0);
 reads.mockClear();
 expect(await store.listJobs(run.runId)).toHaveLength(1);
 expect(reads.mock.calls.map(call => call[0])).toEqual([join(store.runtimeRoot, "adaptive", identity.courseId, identity.syllabusRevisionId, identity.blueprintId, run.runId, "jobs")]);
});
it("warmed reads observe another instance's current run session and job payloads", async () => {
 const { store, other, run, session, job } = await setup();
 await store.readRun(run.runId); await store.readSession(session.sessionId); await store.readJob(job.jobId);
 await other.saveRun({ ...run, state: "recovery-required" });
 await other.saveSession({ ...session, startedAt: "2026-10-08T00:01:00.000Z" });
 await other.saveJob({ ...job, status: "running", attemptNo: 2 });
 expect((await store.readRun(run.runId))?.state).toBe("recovery-required");
 expect((await store.readSession(session.sessionId))?.startedAt).toBe("2026-10-08T00:01:00.000Z");
 expect((await store.readJob(job.jobId))?.attemptNo).toBe(2);
 await expect(store.saveJob({ ...job, inputHash: "d".repeat(64) })).rejects.toThrow("immutable job identity mismatch");
});
it("misses remain discoverable when another instance creates records", async () => {
 const { store, other, job } = await setup();
 const external = await other.ensurePending({ ...identity, blueprintId: "v2" });
 const externalDir = join(other.adaptiveRoot, identity.courseId, identity.syllabusRevisionId, "v2", external.run.runId);
 const hidden = externalDir + ".hidden";
 await fs.rename(externalDir, hidden);
 expect(await store.readRun(external.run.runId)).toBeNull();
 expect(await store.readSession(external.session.sessionId)).toBeNull();
 await fs.rename(hidden, externalDir);
 expect((await store.readRun(external.run.runId))?.blueprintId).toBe("v2");
 expect((await store.readSession(external.session.sessionId))?.blueprintId).toBe("v2");
 const externalJob = { ...job, jobId: "adapt-job-" + "e".repeat(16), runId: external.run.runId, identity: { ...identity, blueprintId: "v2" } };
 expect(await store.readJob(externalJob.jobId)).toBeNull();
 await other.saveJob(externalJob);
 expect((await store.readJob(externalJob.jobId))?.runId).toBe(external.run.runId);
});
it.each(["run", "session", "job"] as const)("warmed %s reads reject external invalid JSON and identity tampering", async kind => {
 const { store, dir, run, session, job } = await setup();
 const read = () => kind === "run" ? store.readRun(run.runId) : kind === "session" ? store.readSession(session.sessionId) : store.readJob(job.jobId);
 await read();
 const file = join(dir, kind === "job" ? "jobs/" + job.jobId + ".json" : kind + ".json");
 const original = await fs.readFile(file, "utf8");
 await fs.writeFile(file, "{"); await expect(read()).rejects.toThrow();
 const record = JSON.parse(original);
 if (kind === "job") record.identity.blueprintId = "v2"; else record.blueprintId = "v2";
 await fs.writeFile(file, JSON.stringify(record)); await expect(read()).rejects.toThrow(/identity mismatch/);
});
it("warmed session checks attempt source and missing session or run still requires recovery", async () => {
 const { store, dir, run, session } = await setup();
 await store.readSession(session.sessionId);
 await fs.writeFile(join(dir, "session.json"), JSON.stringify({ ...session, attempts: [{ attemptId: "att-" + "1".repeat(16), bindingId: "binding", questionId: "q1", activityId: "a1", result: "correct", submittedAt: "2026-10-08T00:00:00.000Z", runId: "run-" + "2".repeat(16), activitySnapshotId: "act-snap-" + "3".repeat(16), evidenceId: "evidence-" + "4".repeat(16) }] }));
 await expect(store.readSession(session.sessionId)).rejects.toThrow("identity mismatch");
 await fs.rm(join(dir, "session.json"));
 await expect(store.readSession(session.sessionId)).rejects.toThrow("requires recovery");
 await fs.writeFile(join(dir, "session.json"), JSON.stringify(session));
 await fs.rm(join(dir, "run.json"));
 await expect(store.readRun(run.runId)).rejects.toThrow("requires recovery");
 await expect(store.readSession(session.sessionId)).rejects.toThrow("requires recovery");
});
it("a missing indexed job is rediscovered after another instance recreates it", async () => {
 const { store, other, dir, job } = await setup();
 await store.readJob(job.jobId);
 await fs.rm(join(dir, "jobs", job.jobId + ".json"));
 expect(await store.readJob(job.jobId)).toBeNull();
 await other.saveJob({ ...job, status: "running" });
 expect((await store.readJob(job.jobId))?.status).toBe("running");
});
