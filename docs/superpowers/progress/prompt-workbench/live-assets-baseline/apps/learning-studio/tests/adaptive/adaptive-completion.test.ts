import { readFile, writeFile, rename } from "node:fs/promises";
import { join } from "node:path";
import { expect, it } from "vitest";
import { AdaptiveLearningService } from "../../src/modules/adaptive/adaptive-learning-service.js";
import { completionHarness } from "./adaptive-completion-fixtures.js";
import { ReviewStore } from "../../src/modules/review/review-store.js";
import type { ReviewItem } from "../../src/modules/review/review-schema.js";
import { buildServer } from "../../src/server/app.js";
import { createFakeCatalog } from "../authoring/fake-catalog.js";
import { waitFor, approveReplacementContract } from "./adaptive-fixtures.js";

it("completion_requires_all_plan_slots_and_coverage", async () => {
  const h = await completionHarness();
  const session = (await h.store.readSession(h.run.sessionId))!;
  await h.store.saveSession({ ...session, activityProgress: [{ activityId: "a0", state: "completed" }] });
  await expect(h.learningService.completeVersion(h.run.sessionId, "complete")).rejects.toMatchObject({ code: "VERSION_INCOMPLETE" });
  expect((await h.store.readRun(h.run.runId))!.completionArchiveId).toBeNull();
  expect(await h.learningService.intents.listPendingCompletionIntents()).toEqual([]);
});
it("cumulative_version_load_gate rejects individually legal steps above the total budget", async () => {
  const h = await completionHarness({ loadMaximum: 1 });
  await expect(h.learningService.completeVersion(h.run.sessionId, "complete")).rejects.toMatchObject({ code: "VERSION_INCOMPLETE" });
  expect((await h.store.readRun(h.run.runId))!.completionArchiveId).toBeNull();
});
it("required sections can be distributed across activities; archived source stays outside versions", async () => {
  const h = await completionHarness();
  const result = await h.learningService.completeVersion(h.run.sessionId, "complete");
  expect(result).toMatchObject({ completed: true, nextBlueprintId: "v2" });
  const run = (await h.store.readRun(h.run.runId))!;
  expect(run.state).toBe("completed");
  expect(await h.store.readArchive(run.runId, run.completionArchiveId!)).toMatchObject({ endedAt: result.endedAt, attemptIds: [], activityRefs: run.activityRefs });
  expect(await h.review.listItems(run.courseId)).toHaveLength(2);
  expect(await h.versions.listSnapshots(run.courseId, run.syllabusRevisionId, run.blueprintId)).toEqual([]);
  await waitFor(async () => (await h.store.listRuns()).some(candidate => candidate.blueprintId === "v2"));
});
it.each(["completion-intent", "archive", "session-close", "run-close", "completion-progress", "marker", "review", "next-run"])("completion_intent_replays_same_endedAt after %s crash", async point => {
  const h = await completionHarness();
  let crashed = false;
  const interrupted = new AdaptiveLearningService({ ...h, crashPoint: current => {
    if (current === point && !crashed) { crashed = true; throw new Error("injected crash"); }
  } });
  await interrupted.completeVersion(h.run.sessionId, "complete").catch(() => undefined);
  const intent = (await interrupted.intents.readCompletionByKey(h.run.sessionId, "complete"))!;
  expect(intent).not.toBeNull();
  const result = await h.learningService.completeVersion(h.run.sessionId, "complete");
  expect(result.endedAt).toBe(intent.archive.endedAt);
  expect((await h.learning.readProgress(h.run.courseId))!.completedAt[h.run.blueprintId]).toBe(intent.archive.endedAt);
  expect(await h.review.listItems(h.run.courseId)).toHaveLength(2);
  expect((await h.store.listRuns()).filter(run => run.blueprintId === "v2")).toHaveLength(1);
  await expect(h.learningService.submitAttempt(h.run.sessionId, "b0", "121", "new", h.snapshots[0]!.activitySnapshotId)).rejects.toMatchObject({ code: "SESSION_CONFLICT" });
  await waitFor(async () => (await h.generation.statusForRun((await h.store.listRuns()).find(run => run.blueprintId === "v2")!.runId)).status === "failed");
});

it("partial review write failure keeps completion and one next pending while continue repairs review", async () => {
  const h = await completionHarness();
  let failed = false;
  class PartialReviewStore extends ReviewStore {
    override async saveItem(item: ReviewItem): Promise<void> {
      if (!failed && item.questionId === "q1") {
        failed = true;
        throw new Error("injected downstream failure");
      }
      await super.saveItem(item);
    }
  }
  const partial = new PartialReviewStore(h.review.reviewRoot);
  const service = new AdaptiveLearningService({ ...h, review: partial });
  const result = await service.completeVersion(h.run.sessionId, "complete");
  expect(result.completed).toBe(true);
  expect((await h.store.readRun(h.run.runId))!.state).toBe("completed");
  expect(await partial.listItems(h.run.courseId)).toHaveLength(1);
  expect(await partial.listMarkers()).toHaveLength(1);
  expect((await h.store.listRuns()).filter(run => run.blueprintId === "v2")).toHaveLength(1);
  expect(await service.continueRun(h.run.sessionId, "continue")).toMatchObject({ status: expect.any(String) });
  expect(await partial.listItems(h.run.courseId)).toHaveLength(2);
  expect(await partial.listMarkers()).toEqual([]);
  expect((await h.store.readSession(h.run.sessionId))!.endedAt).toBe(result.endedAt);
  await waitFor(async () => (await Promise.all((await h.store.listRuns()).map(run => h.store.listJobs(run.runId)))).flat().every(job => job.status !== "running" && job.status !== "queued"));
});
it("completion-intent alone closes the answer boundary before run state persists", async () => {
  const h = await completionHarness();
  const interrupted = new AdaptiveLearningService({ ...h, crashPoint: point => { if (point === "completion-intent") throw new Error("crash"); } });
  await expect(interrupted.completeVersion(h.run.sessionId, "complete")).rejects.toThrow("crash");
  await expect(h.learningService.submitAttempt(h.run.sessionId, "b0", "121", "answer", h.snapshots[0]!.activitySnapshotId)).rejects.toMatchObject({ code: "SESSION_CONFLICT" });
});
it("actual HTTP completion requires adaptive key and replays fixed completion without exposing evidence", async () => {
  const h = await completionHarness();
  const app = await buildServer({ catalog: createFakeCatalog(), runtimeRoot: h.root, outlineGenerator: null, contractGenerator: null, versionGenerator: null, adaptiveGenerator: null });
  try {
    const url = `/api/learning/sessions/${h.run.sessionId}/complete-version`;
    expect((await app.inject({ method: "POST", url })).statusCode).toBe(400);
    const first = await app.inject({ method: "POST", url, headers: { "idempotency-key": "complete" } });
    expect(first.statusCode).toBe(200);
    const repeat = await app.inject({ method: "POST", url, headers: { "idempotency-key": "complete" } });
    expect(repeat.json()).toEqual(first.json());
    expect(JSON.stringify(first.json())).not.toMatch(/evidence|answer|diagnostic|archive/);
    await waitFor(async () => (await Promise.all((await h.store.listRuns()).map(run => h.store.listJobs(run.runId)))).flat().every(job => job.status !== "running" && job.status !== "queued"));
  } finally {
    await app.close();
  }
});

it("replaying downstream completion does not reopen an already completed run on a later failure", async () => {
  const h = await completionHarness();
  const generation = h.generation;
  const schedule = generation.scheduleBootstrap.bind(generation);
  generation.scheduleBootstrap = async () => { throw new Error("allocation unavailable"); };
  const service = new AdaptiveLearningService({ ...h, generation });
  const first = await service.completeVersion(h.run.sessionId, "complete");
  expect((await service.intents.readCompletionByKey(h.run.sessionId, "complete"))!.phase).toBe("committed");
  const interrupted = new AdaptiveLearningService({ ...h, generation, crashPoint: point => {
    if (point === "archive") throw new Error("replay failure");
  } });
  await interrupted.completeVersion(h.run.sessionId, "complete").catch(() => undefined);
  expect((await h.store.readRun(h.run.runId))!.state).toBe("completed");
  expect((await h.store.readSession(h.run.sessionId))!.endedAt).toBe(first.endedAt);
  generation.scheduleBootstrap = schedule;
  await service.continueRun(h.run.sessionId, "retry");
  expect((await h.store.listRuns()).filter(run => run.blueprintId === "v2")).toHaveLength(1);
  await waitFor(async () => (await Promise.all((await h.store.listRuns()).map(run => h.store.listJobs(run.runId)))).flat().every(job => job.status !== "running" && job.status !== "queued"));
});

it.each([{ missingCoverage: true }, { missingSections: true }])("completion rejects missing actual goals or teaching sections before archiving: %j", async options => {
  const h = await completionHarness(options);
  await expect(h.learningService.completeVersion(h.run.sessionId, "complete")).rejects.toMatchObject({ code: "VERSION_INCOMPLETE" });
  expect((await h.store.readRun(h.run.runId))!.completionArchiveId).toBeNull();
});
it("archive freezes every actual wrong and correct attempt and creates wrong-answer review from that source", async () => {
  const h = await completionHarness();
  const session = (await h.store.readSession(h.run.sessionId))!;
  await h.store.saveSession({ ...session, activityProgress: [] });
  await h.learningService.submitAttempt(session.sessionId, "b0", "100", "wrong", h.snapshots[0]!.activitySnapshotId);
  await h.learningService.submitAttempt(session.sessionId, "b0", "121", "correct", h.snapshots[0]!.activitySnapshotId);
  await h.learningService.completeActivity(session.sessionId, "a0", "read0", h.snapshots[0]!.activitySnapshotId);
  await h.learningService.submitAttempt(session.sessionId, "b1", "121", "second", h.snapshots[1]!.activitySnapshotId);
  await h.learningService.completeActivity(session.sessionId, "a1", "read1", h.snapshots[1]!.activitySnapshotId);
  await h.learningService.completeVersion(session.sessionId, "complete");
  const closed = (await h.store.readSession(session.sessionId))!;
  const run = (await h.store.readRun(h.run.runId))!;
  expect((await h.store.readArchive(run.runId, run.completionArchiveId!))!.attemptIds).toEqual(closed.attempts.map(attempt => attempt.attemptId));
  expect(closed.attempts.map(attempt => attempt.result)).toEqual(["incorrect", "correct", "correct"]);
  expect((await h.review.listItems(run.courseId)).find(item => item.questionId === "q0")).toMatchObject({ origin: "wrong-answer", lastResult: "gap-found", source: { kind: "activity-snapshot", runId: run.runId, activitySnapshotId: h.snapshots[0]!.activitySnapshotId } });
  await waitFor(async () => (await Promise.all((await h.store.listRuns()).map(run => h.store.listJobs(run.runId)))).flat().every(job => job.status !== "running" && job.status !== "queued"));
});
it("all blueprints already satisfied after this completion allocates no next run", async () => {
  const h = await completionHarness({ loadMaximum: 2 });
  const pointer = await h.syllabus.readCurrentPointer(h.run.courseId);
  const revision = (await h.syllabus.readRevision(h.run.courseId, "rev-" + pointer.revisionNumber))!;
  const earlier = revision.content.versionBlueprints.filter(blueprint => blueprint.id !== h.run.blueprintId).map(blueprint => blueprint.id);
  await h.learning.saveProgress({ courseId: h.run.courseId, syllabusRevisionId: h.run.syllabusRevisionId,
    completedBlueprintIds: earlier, completedAt: Object.fromEntries(earlier.map(id => [id, "2026-10-08T00:00:00.000Z"])), updatedAt: "2026-10-08T00:00:00.000Z" });
  expect(await h.learningService.completeVersion(h.run.sessionId, "complete")).toMatchObject({ nextBlueprintId: null });
  expect(await h.store.listRuns()).toHaveLength(1);
});

it("frozen contract completion and next bootstrap ignore a newly approved current contract", async () => {
  const h = await completionHarness();
  const replacement = await approveReplacementContract(h);
  expect(replacement.approved.contractRevisionId).not.toBe(h.context.contractRevisionId);
  const result = await h.learningService.completeVersion(h.run.sessionId, "frozen-complete");
  expect(result.completed).toBe(true);
  const next = (await h.store.listRuns()).find(run => run.blueprintId === "v2")!;
  const jobs = await h.store.listJobs(next.runId);
  expect(jobs).toHaveLength(1);
  const input = await h.store.readInput(jobs[0]!.jobId);
  expect(input.context.contractRevisionId).toBe(h.context.contractRevisionId);
  expect(input.context.learningDesign.contentPolicy.requiredSections).toEqual(replacement.original.content.contract.contentPolicy.requiredSections);
  await waitFor(async () => (await h.generation.statusForRun(next.runId)).status === "failed");
});
it.each(["missing", "sha-mismatch"])("completion refuses %s frozen contract even while replacement current is valid", async damage => {
  const h = await completionHarness();
  const replacement = await approveReplacementContract(h);
  const historical = join(h.contractStore.syllabusRoot, h.run.courseId, "contract", "rev-1");
  if (damage === "missing") await rename(historical, historical + "-unavailable");
  else {
    const file = join(historical, "content.json");
    await writeFile(file, (await readFile(file, "utf8")) + " ");
  }
  expect((await h.contractStore.readCurrentRevision(h.run.courseId))!.manifest.contractRevisionId).toBe(replacement.approved.contractRevisionId);
  await expect(h.learningService.completeVersion(h.run.sessionId, "broken-frozen")).rejects.toMatchObject({ code: "RECOVERY_REQUIRED" });
  expect(await h.learningService.intents.listPendingCompletionIntents()).toEqual([]);
});

it.each([{ maxima: [2, 3, null], completed: true }, { maxima: [null, 3, 2], completed: true }, { maxima: [1, 3, null], completed: false }, { maxima: [null, null], completed: true }])("completion applies the same strict duplicate/null maximum as publication: %j", async ({ maxima, completed }) => {
  const h = await completionHarness({ loadRules: maxima.map(maximum => ({ metric: "content-block-count", target: "contentBlocks", maximum, unit: "blocks" })) });
  if (completed) {
    expect(await h.learningService.completeVersion(h.run.sessionId, "finish")).toMatchObject({ completed: true });
    await waitFor(async () => (await Promise.all((await h.store.listRuns()).map(run => h.store.listJobs(run.runId)))).flat().every(job => job.status !== "queued" && job.status !== "running"));
  } else {
    await expect(h.learningService.completeVersion(h.run.sessionId, "finish")).rejects.toMatchObject({ code: "VERSION_INCOMPLETE" });
    expect((await h.store.readRun(h.run.runId))!.completionArchiveId).toBeNull();
  }
});
