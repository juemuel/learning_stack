import { expect, it } from "vitest";
import { learningHarness } from "./adaptive-learning-fixtures.js";
import { waitFor } from "./adaptive-fixtures.js";
it("view derives planned slots from empty persisted progress without writes or secret fields", async () => {
  const h = await learningHarness();
  const before = await h.store.readSession(h.run.sessionId);
  const view = await h.learningService.getLearningView(h.run.sessionId);
  expect(view.slots).toEqual([{ slotId: "a0", title: "Step 0", state: "not-started", ready: true }, { slotId: "a1", title: "Step 1", state: "not-started", ready: false }]);
  expect(view.activitySources[0]!.source).toEqual({ kind: "activity-snapshot", runId: h.run.runId, activitySnapshotId: h.snapshot.activitySnapshotId });
  expect(JSON.stringify(view)).not.toMatch(/accepted|evidenceId|correctChoice|feedback|requestHash/);
  expect(await h.store.readSession(h.run.sessionId)).toEqual(before);
  expect(await h.store.listJobs(h.run.runId)).toEqual([]);
});
it("wrong then correct persists all evidence and initializes planned progress before scheduling", async () => {
  const h = await learningHarness();
  const wrong = await h.learningService.submitAttempt(h.run.sessionId, "b", "100", "wrong", h.snapshot.activitySnapshotId);
  expect(wrong).toMatchObject({ result: "incorrect", activityCompleted: false });
  expect(await h.store.listJobs(h.run.runId)).toEqual([]);
  const correct = await h.learningService.submitAttempt(h.run.sessionId, "b", "121", "correct", h.snapshot.activitySnapshotId);
  expect(correct).toMatchObject({ result: "correct", activityCompleted: true });
  const session = (await h.store.readSession(h.run.sessionId))!;
  expect(session.activityProgress).toEqual([{ activityId: "a0", state: "completed" }, { activityId: "a1", state: "not-started" }]);
  expect(session.attempts.map(attempt => attempt.result)).toEqual(["incorrect", "correct"]);
  const evidence = await Promise.all(session.attempts.map(attempt => h.store.readEvidence(h.run.runId, attempt.evidenceId)));
  expect(evidence.map(record => record!.answer)).toEqual(["100", "121"]);
  await waitFor(async () => (await h.generation.statusForRun(h.run.runId)).status === "failed");
  const job = (await h.store.listJobs(h.run.runId))[0]!;
  const input = await h.store.readInput(job.jobId);
  expect(input.kind === "activity" && input.context.evidence.map(record => record.answer)).toEqual(["100", "121"]);
});
it.each(["act-snap-" + "9".repeat(16), "../escape"])("wrong source %s rejects before evidence or progress writes", async source => {
  const h = await learningHarness();
  const before = await h.store.readSession(h.run.sessionId);
  await expect(h.learningService.submitAttempt(h.run.sessionId, "b", "121", "bad", source)).rejects.toMatchObject({ status: 409, code: "CONTENT_SOURCE_MISMATCH" });
  expect(await h.store.readSession(h.run.sessionId)).toEqual(before);
});
it.each([4000, 4001])("short answer limit %s is checked before durable writes", async length => {
  const h = await learningHarness();
  const submit = h.learningService.submitAttempt(h.run.sessionId, "b", "x".repeat(length), "bounded", h.snapshot.activitySnapshotId);
  if (length === 4000) expect(await submit).toMatchObject({ result: "incorrect" });
  else { await expect(submit).rejects.toMatchObject({ status: 400 }); expect((await h.store.readSession(h.run.sessionId))!.attempts).toEqual([]); }
});
it.each([{ answer: ["c0", "c0"] }, { answer: ["not-a-choice"] }, { answer: Array.from({ length: 11 }, (_, i) => "c" + i) }, { answer: { value: "c0" } }])("invalid multiple choices reject %j", async ({ answer }) => {
  const h = await learningHarness("multiple-choice");
  await expect(h.learningService.submitAttempt(h.run.sessionId, "b", answer, "bounded", h.snapshot.activitySnapshotId)).rejects.toMatchObject({ status: 400, code: "INVALID_ANSWER" });
  expect((await h.store.readSession(h.run.sessionId))!.attempts).toEqual([]);
});
it("ten actual choice IDs are accepted", async () => {
  const h = await learningHarness("multiple-choice");
  expect(await h.learningService.submitAttempt(h.run.sessionId, "b", Array.from({ length: 10 }, (_, i) => "c" + i), "ten", h.snapshot.activitySnapshotId)).toMatchObject({ result: "correct", activityCompleted: true });
  await waitFor(async () => (await h.generation.statusForRun(h.run.runId)).status === "failed");
});
it.each(["self-check", "recall-prompt"] as const)("%s never proves mastery or marks reading completed", async type => {
  const h = await learningHarness(type);
  const answer = type === "self-check" ? "gap-found" : "I recalled compound interest";
  expect(await h.learningService.submitAttempt(h.run.sessionId, "b", answer, "self", h.snapshot.activitySnapshotId)).toMatchObject({ activityCompleted: false, result: type === "self-check" ? "self-checked" : "recalled" });
  expect((await h.store.readSession(h.run.sessionId))!.activityProgress[0]!.state).toBe("in-progress");
  await h.learningService.completeActivity(h.run.sessionId, "a0", "read", h.snapshot.activitySnapshotId);
  await waitFor(async () => (await h.generation.statusForRun(h.run.runId)).status === "failed");
});
it("completed blueprint cannot be reopened by another start key", async () => {
  const h = await learningHarness();
  await h.learning.saveProgress({ courseId: h.run.courseId, syllabusRevisionId: h.run.syllabusRevisionId, completedBlueprintIds: [h.run.blueprintId], completedAt: {}, updatedAt: "2026-10-08T00:00:00.000Z" });
  await expect(h.learningService.startOrResume(h.run.courseId, h.run.blueprintId, "new")).rejects.toMatchObject({ status: 409, code: "VERSION_LOCKED" });
});
it("another published run with colliding local question IDs cannot supply this session's answer source", async () => {
  const h = await learningHarness();
  const otherIdentity = { ...h.context.identity, blueprintId: "v2" };
  const other = await h.store.ensurePending(otherIdentity);
  const snapshot = { ...h.snapshot, identity: otherIdentity, runId: other.run.runId, activitySnapshotId: "act-snap-" + "8".repeat(16) };
  await h.store.writeActivityCandidate(snapshot);
  await h.store.saveRun({ ...other.run, state: "active", planId: snapshot.planId, activityRefs: [{ slotId: "a0", activitySnapshotId: snapshot.activitySnapshotId, inputHash: snapshot.provenance.inputHash, jobId: snapshot.provenance.jobId }] });
  const before = await h.store.readSession(h.run.sessionId);
  await expect(h.learningService.submitAttempt(h.run.sessionId, "b", "121", "other-source", snapshot.activitySnapshotId)).rejects.toMatchObject({ status: 409, code: "CONTENT_SOURCE_MISMATCH" });
  expect(await h.store.readSession(h.run.sessionId)).toEqual(before);
});
it.each(["completing", "completed", "recovery-required"] as const)("%s run refuses new answers before writes", async state => {
  const h = await learningHarness();
  await h.store.saveRun({ ...(await h.store.readRun(h.run.runId))!, state });
  const before = await h.store.readSession(h.run.sessionId);
  await expect(h.learningService.submitAttempt(h.run.sessionId, "b", "121", "closed", h.snapshot.activitySnapshotId)).rejects.toMatchObject({ status: 409 });
  expect(await h.store.readSession(h.run.sessionId)).toEqual(before);
});
it("stale active revision refuses answers before writes", async () => {
  const h = await learningHarness();
  const pointer = await h.syllabus.readCurrentPointer(h.run.courseId);
  await h.syllabus.writeCurrentPointer(h.run.courseId, { ...pointer, syllabusRevisionId: "syl-replaced" });
  await expect(h.learningService.submitAttempt(h.run.sessionId, "b", "121", "stale", h.snapshot.activitySnapshotId)).rejects.toMatchObject({ status: 409, code: "SYLLABUS_CHANGED" });
  expect((await h.store.readSession(h.run.sessionId))!.attempts).toEqual([]);
});
it.each(["missing", "c10", ["c0"], { value: "c0" }])("single choice rejects an answer outside actual scalar IDs: %j", async answer => {
  const h = await learningHarness("single-choice");
  await expect(h.learningService.submitAttempt(h.run.sessionId, "b", answer, "illegal", h.snapshot.activitySnapshotId)).rejects.toMatchObject({ status: 400, code: "INVALID_ANSWER" });
});
it("self-check rejects unknown assessment enums", async () => {
  const h = await learningHarness("self-check");
  await expect(h.learningService.submitAttempt(h.run.sessionId, "b", "mastered", "illegal", h.snapshot.activitySnapshotId)).rejects.toMatchObject({ status: 400, code: "INVALID_ANSWER" });
});
it("starting after plan publication initializes persisted progress while pending start remains usable", async () => {
  const h = await learningHarness();
  await h.learningService.startOrResume(h.run.courseId, h.run.blueprintId, "start");
  expect((await h.store.readSession(h.run.sessionId))!.activityProgress).toEqual([{ activityId: "a0", state: "not-started" }, { activityId: "a1", state: "not-started" }]);
});
it("a corrupted run reference cannot authorize writes against the snapshot", async () => {
  const h = await learningHarness();
  const run = (await h.store.readRun(h.run.runId))!;
  await h.store.saveRun({ ...run, activityRefs: [{ ...run.activityRefs[0]!, inputHash: "a".repeat(64) }] });
  await expect(h.learningService.submitAttempt(h.run.sessionId, "b", "121", "bad-ref", h.snapshot.activitySnapshotId)).rejects.toMatchObject({ status: 409, code: "RECOVERY_REQUIRED" });
  expect((await h.store.readSession(h.run.sessionId))!.attempts).toEqual([]);
});
it("safe GET reflects run recovery state even without a generation job", async () => {
  const h = await learningHarness();
  await h.store.saveRun({ ...(await h.store.readRun(h.run.runId))!, state: "recovery-required" });
  expect((await h.learningService.getLearningView(h.run.sessionId)).generation.status).toBe("recovery-required");
});
