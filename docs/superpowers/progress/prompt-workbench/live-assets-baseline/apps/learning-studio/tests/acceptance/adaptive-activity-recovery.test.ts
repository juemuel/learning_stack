import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { buildServer } from "../../src/server/app.js";
import { LearningStore } from "../../src/modules/learning/learning-store.js";
import { reviewItemSchema, reviewSessionSchema } from "../../src/modules/review/review-schema.js";
import { completionHarness } from "../adaptive/adaptive-completion-fixtures.js";
import { createFakeCatalog } from "../authoring/fake-catalog.js";
import { expect, it } from "vitest";
import { AdaptiveIntentStore } from "../../src/modules/adaptive/adaptive-intent-store.js";
import { httpHarness, eventually, ProtocolProvider } from "./adaptive-http-fixture.js";
it("actual buildServer restart replays evidence-before-progress before publication and preserves one attempt per key", async () => {
  const h = await httpHarness(); await h.activate();
  const view = await eventually(h.view, v => v.activities.length === 1);
  const id = view.session.sessionId;
  const body = { answer: "right", activitySnapshotId: view.activitySources[0].source.activitySnapshotId };
  const url = `/api/learning/sessions/${id}/question-bindings/step-0-binding/attempts`;
  expect((await h.request(url, body, "answer")).status).toBe(200);
  await eventually(h.view, v => v.activities.length === 2);
  const intents = new AdaptiveIntentStore(h.store);
  const intent = (await intents.readAttemptByKey(id, "answer"))!;
  await intents.saveAttemptPhase(intent, "evidence");
  const session = (await h.store.readSession(id))!;
  await h.store.saveSession({ ...session, attempts: [], activityProgress: session.activityProgress.map(entry => ({ ...entry, state: "not-started" })) });
  const calls = h.provider!.inputs.length;
  await h.restart();
  const restored = await h.view();
  expect(restored.session.attempts).toHaveLength(1);
  expect(restored.session.activityProgress[0].state).toBe("completed");
  expect((await h.request(url, body, "answer")).body.result).toBe("correct");
  expect((await h.store.readSession(id))!.attempts).toHaveLength(1);
  expect(h.provider!.inputs).toHaveLength(calls);
});
it("actual buildServer restart replays archive-before-session and preserves original completion time and review identities", async () => {
  const h = await httpHarness(); await h.activate();
  let view = await eventually(h.view, v => v.activities.length === 1);
  const id = view.session.sessionId;
  for (let order = 0; order < 3; order++) {
    view = await eventually(h.view, v => v.activities.length > order);
    const activitySnapshotId = view.activitySources.find((entry: { activityId: string }) => entry.activityId === `step-${order}`).source.activitySnapshotId;
    await h.request(`/api/learning/sessions/${id}/${order === 1 ? "activities/step-1/complete" : `question-bindings/step-${order}-binding/attempts`}`, { activitySnapshotId, ...(order === 1 ? {} : { answer: "right" }) }, `slot-${order}`);
  }
  const result = await h.request(`/api/learning/sessions/${id}/complete-version`, undefined, "complete");
  await eventually(() => h.store.listRuns(), runs => runs.length === 2);
  const intents = new AdaptiveIntentStore(h.store);
  const intent = (await intents.readCompletionByKey(id, "complete"))!;
  await intents.saveCompletionPhase(intent, "archive");
  const session = (await h.store.readSession(id))!;
  await h.store.saveSession({ ...session, endedAt: null });
  await h.restart();
  expect((await h.store.readSession(id))!.endedAt).toBe(result.body.endedAt);
  expect((await h.request(`/api/learning/sessions/${id}/complete-version`, undefined, "complete")).body).toEqual(result.body);
  expect((await h.request(`/api/review/courses/${h.courseId}/queue`)).body.entries).toHaveLength(2);
  expect(await h.store.listRuns()).toHaveLength(2);
});
it("null adaptive provider stays adaptive and failed across restart and GET; it never falls back or retries", async () => {
  const h = await httpHarness(null); await h.activate();
  const view = await eventually(h.view, v => v.generation.status === "failed");
  const run = (await h.store.listRuns())[0]!;
  const before = await h.store.listJobs(run.runId);
  await h.restart(); for (let i = 0; i < 3; i++) await h.view();
  expect(await h.store.listJobs(run.runId)).toEqual(before);
  expect(view.runtimeMode).toBe("adaptive-activity");
  expect(view.activities).toEqual([]);
  expect(view.generation.errorCode).toBe("AI_UNAVAILABLE");
});

it("actual startup repairs an activated first pending run with no job once", async () => {
  const h = await httpHarness(); await h.activatePending();
  const run = (await h.store.listRuns())[0]!;
  expect(await h.store.listJobs(run.runId)).toEqual([]);
  await h.restart(); await eventually(h.view, v => v.activities.length === 1);
  expect(h.provider!.plans).toBe(1); expect(h.provider!.inputs).toHaveLength(1);
  expect((await h.store.listRuns())[0]!.runId).toBe(run.runId);
  await h.restart(); expect(h.provider!.plans).toBe(1); expect(h.provider!.inputs).toHaveLength(1);
});
it("ref-before-job-success restart accepts committed activity without a duplicate provider call", async () => {
  const h = await httpHarness(); await h.activate();
  await eventually(h.view, v => v.activities.length === 1);
  const run = (await h.store.listRuns())[0]!;
  const jobs = await h.store.listJobs(run.runId);
  const published = jobs.find(job => job.kind === "activity")!;
  await h.store.saveJob({ ...published, status: "running" });
  await h.restart();
  expect((await h.store.listJobs(run.runId)).find(job => job.jobId === published.jobId)!.status).toBe("succeeded");
  expect(h.provider!.inputs).toHaveLength(1);
  expect((await h.view()).activities).toHaveLength(1);
});
it("next pending-before-job allocation fault preserves endedAt and startup schedules only next bootstrap", async () => {
  const h = await httpHarness(); await h.activate();
  let view = await eventually(h.view, v => v.activities.length === 1);
  const id = view.session.sessionId;
  for (let order = 0; order < 3; order++) {
    view = await eventually(h.view, v => v.activities.length > order);
    const activitySnapshotId = view.activitySources.find((entry: { activityId: string }) => entry.activityId === `step-${order}`).source.activitySnapshotId;
    await h.request(`/api/learning/sessions/${id}/${order === 1 ? "activities/step-1/complete" : `question-bindings/step-${order}-binding/attempts`}`, { activitySnapshotId, ...(order === 1 ? {} : { answer: "right" }) }, `slot-${order}`);
  }
  const result = await h.faultLearning().completeVersion(id, "complete");
  const next = (await h.store.listRuns()).find(run => run.blueprintId === "v2")!;
  expect(await h.store.listJobs(next.runId)).toEqual([]);
  expect((await h.store.readSession(id))!.endedAt).toBe(result.endedAt);
  await h.restart();
  await eventually(() => h.store.readRun(next.runId), run => run!.activityRefs.length === 1);
  expect(h.provider!.plans).toBe(2); expect(h.provider!.inputs).toHaveLength(4);
  expect((await h.store.readSession(id))!.endedAt).toBe(result.endedAt);
  expect(await h.store.listRuns()).toHaveLength(2);
});

it("actual buildServer restart preserves legacy learning and review sources and their original bytes alongside adaptive content", async () => {
  // Reuse the mixed-source/completion fixture; no provider or new runtime framework.
  const h = await completionHarness();
  const legacyRevision = "syl-" + "e".repeat(16);
  const now = "2026-10-08T00:00:00.000Z";
  const manifest = await h.versions.writeSnapshotPackage({
    courseId: h.run.courseId,
    syllabusRevisionId: legacyRevision,
    blueprintId: "legacy",
    content: { activities: [h.snapshots[0]!.activity] },
    questions: { questions: h.snapshots[0]!.questions },
    attempt: { attemptNo: 1, eventId: "legacy", key: "legacy", requestHash: "legacy" },
    generatorStrategy: "explicit-fixture",
    validation: { status: "valid", gateVersion: "test", checkedAt: now },
    summaryForNextVersion: "Legacy",
    tempKey: "legacy",
    contractRevisionId: h.context.contractRevisionId
  });
  const snapshotId = manifest.metadata.snapshotId;
  const legacyLearning = new LearningStore(join(h.root, "learning", "sessions"), join(h.root, "learning", "progress"));
  const sessionId = "sess-" + "e".repeat(16);
  await legacyLearning.saveSession({
    sessionId, courseId: h.run.courseId, syllabusRevisionId: legacyRevision,
    blueprintId: "legacy", snapshotId, learnerId: "default", key: "legacy", requestHash: "legacy",
    lastActivityId: "a0", activityProgress: [{ activityId: "a0", state: "in-progress" }],
    attempts: [], startedAt: now, endedAt: null
  });
  const item = {
    itemId: "review-itm-" + "e".repeat(16), courseId: h.run.courseId,
    questionId: "q0", sourceSnapshotId: snapshotId, sourceBlueprintId: "legacy",
    sourceActivityId: "a0", originBindingId: "b0", knowledgePointIds: [], origin: "reviewable",
    status: "pending", passStreak: 0, lastResult: null, nextReviewAt: now, createdAt: now, updatedAt: now
  };
  await h.review.saveItem(reviewItemSchema.parse(item));
  const itemPath = join(h.review.reviewRoot, item.courseId, "items", item.itemId + ".json");
  await writeFile(itemPath, JSON.stringify(item));
  const reviewSession = {
    reviewSessionId: "review-ses-" + "e".repeat(16), courseId: item.courseId,
    items: [{ itemId: item.itemId, questionId: "q0", sourceSnapshotId: snapshotId, answered: false, result: null }],
    mode: "review", key: "legacy", requestHash: "hash", startedAt: now, endedAt: null
  };
  await h.review.saveSession(reviewSessionSchema.parse(reviewSession));
  const reviewSessionPath = join(h.review.reviewRoot, item.courseId, "sessions", reviewSession.reviewSessionId + ".json");
  await writeFile(reviewSessionPath, JSON.stringify(reviewSession));
  const snapshotRoot = join(h.root, "versions", item.courseId, legacyRevision, "legacy", snapshotId);
  const oldPaths = [
    join(legacyLearning.sessionsRoot, sessionId + ".json"), itemPath, reviewSessionPath,
    ...["manifest.json", "content.json", "questions.json"].map(name => join(snapshotRoot, name))
  ];
  const before = await Promise.all(oldPaths.map(path => readFile(path)));
  const options = {
    catalog: createFakeCatalog(), runtimeRoot: h.root,
    contractGenerator: null, outlineGenerator: null, versionGenerator: null,
    adaptiveGenerator: null, answerJudge: null
  };
  let app = await buildServer(options);
  try {
    for (let restart = 0; restart < 2; restart++) {
      const base = await app.listen({ host: "127.0.0.1", port: 0 });
      const read = async (path: string) => {
        const response = await fetch(base + path);
        expect(response.status).toBe(200);
        return response.json();
      };
      const learningView = await read(`/api/learning/sessions/${sessionId}`);
      expect(learningView.session.snapshotId).toBe(snapshotId);
      expect(learningView.session.activityProgress).toEqual([{ activityId: "a0", state: "in-progress" }]);
      expect(learningView.questions[0].prompt).toBe("What is the balance?");
      const queue = await read(`/api/review/courses/${item.courseId}/queue`);
      expect(queue.entries.find((entry: { itemId: string }) => entry.itemId === item.itemId).source)
        .toEqual({ kind: "version-snapshot", snapshotId });
      const view = await read(`/api/review/sessions/${reviewSession.reviewSessionId}`);
      expect(view.questionItems[0].question.prompt).toBe("What is the balance?");
      expect(view.questionItems[0].source).toEqual({ kind: "version-snapshot", snapshotId });
      expect(JSON.stringify(view)).not.toContain('"accepted"');
      expect(await Promise.all(oldPaths.map(path => readFile(path)))).toEqual(before);
      await app.close();
      if (restart === 0) app = await buildServer(options);
    }
  } finally {
    await app.close();
  }
});

it.each(["succeeded", "running"] as const)("finite-budget completed run restarts with the first job %s and later published refs without repeated providers", async firstStatus => {
  const provider = new ProtocolProvider(2);
  const generate = provider.generateActivity.bind(provider);
  provider.generateActivity = async context => {
    const payload = await generate(context);
    payload.activity.contentBlocks = [payload.activity.contentBlocks[0]!];
    payload.activity.questionBindings = payload.activity.questionBindings.map(binding => ({ ...binding, placement: "activity-end" as const }));
    return payload;
  };
  const h = await httpHarness(provider, { blockMaximum: 2 });
  await h.activate();
  let view = await eventually(h.view, v => v.activities.length === 1);
  const sessionId = view.session.sessionId;
  await h.request(`/api/learning/sessions/${sessionId}/question-bindings/step-0-binding/attempts`, { answer: "right", activitySnapshotId: view.activitySources[0].source.activitySnapshotId }, "first-answer");
  view = await eventually(h.view, v => v.activities.length === 2);
  await h.request(`/api/learning/sessions/${sessionId}/activities/step-1/complete`, { activitySnapshotId: view.activitySources[1].source.activitySnapshotId }, "second-read");
  const result = await h.request(`/api/learning/sessions/${sessionId}/complete-version`, undefined, "finish");
  expect(result.status).toBe(200);
  await eventually(() => h.store.listRuns(), runs => runs.some(run => run.blueprintId === "v2" && run.activityRefs.length === 1));
  await eventually(async () => (await Promise.all((await h.store.listRuns()).map(run => h.store.listJobs(run.runId)))).flat(), jobs => jobs.every(job => job.status === "succeeded"));
  const run = (await h.store.listRuns()).find(run => run.sessionId === sessionId)!;
  const session = await h.store.readSession(sessionId);
  const archive = await h.store.readArchive(run.runId, run.completionArchiveId!);
  const first = (await h.store.listJobs(run.runId)).find(job => job.slotId === "step-0")!;
  const input = await h.store.readInput(first.jobId);
  expect(input.prerequisiteRefs).toEqual([]);
  expect(run.activityRefs).toHaveLength(2);
  await h.store.saveJob({ ...first, status: firstStatus });
  const plans = provider.plans;
  const bodies = provider.inputs.length;
  await h.restart();
  expect(await h.store.readRun(run.runId)).toEqual(run);
  expect(await h.store.readSession(sessionId)).toEqual(session);
  expect(await h.store.readArchive(run.runId, run.completionArchiveId!)).toEqual(archive);
  expect((await h.store.readJob(first.jobId))!.status).toBe("succeeded");
  expect((await h.view()).completion).toEqual({ status: "completed" });
  expect((await h.request(`/api/learning/sessions/${sessionId}/complete-version`, undefined, "finish")).body).toEqual(result.body);
  expect(provider.plans).toBe(plans);
  expect(provider.inputs).toHaveLength(bodies);
});
