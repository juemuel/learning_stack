import { readFile, writeFile, rename } from "node:fs/promises";
import { join } from "node:path";
import { AdaptiveGenerationService } from "../../src/modules/adaptive/adaptive-generation-service.js";
import { expect, it } from "vitest";
import { harness, activity, waitFor, approveReplacementContract } from "./adaptive-fixtures.js";
import type { ActivityContext } from "../../src/modules/adaptive/adaptive-generator.js";

async function setup(options: { loadMaximum?: number } = {}) {
  const h = await harness(options);
  const calls: ActivityContext[] = [];
  let planCalls = 0;
  let fail = false;
  const generator = { async plan() {
    planCalls++;
    await h.lock.withLock(h.run.courseId, async () => {
      expect((await h.store.readSession(h.run.sessionId))!.startedAt).toBeNull();
      expect((await h.store.readRun(h.run.runId))!.state).toBe("pending");
    });
    return { slots: [0, 1].map(order => ({ slotId: "a" + order, order, title: "Step " + order, goal: h.context.blueprint.learningGoal, dependsOn: order ? ["a0"] : [], requiredCoverage: [h.context.blueprint.learningGoal], requiredSections: order ? [] : h.context.learningDesign.contentPolicy.requiredSections })), requiredCoverage: [h.context.blueprint.learningGoal] }; }, async generateActivity(context: ActivityContext) { calls.push(context); if (fail) throw new Error("provider failed"); return activity(context); } };
  const service = new AdaptiveGenerationService({ ...h, generator, strategyName: "explicit-test-fake" });
  return { ...h, syllabusService: h.service, service, calls, generator, get planCalls() { return planCalls; }, setFail(value: boolean) { fail = value; } };
}
it("bootstrap_replay_resumes_plan_and_first_only, status stays read-only", async () => {
  const h = await setup();
  await Promise.all([h.service.scheduleBootstrap(h.run.runId), h.service.scheduleBootstrap(h.run.runId)]);
  await waitFor(async () => {
    const status = await h.service.statusForRun(h.run.runId);
    if (status.status === "failed") throw new Error("unexpected failure: " + JSON.stringify(await h.store.listJobs(h.run.runId)));
    return (await h.store.readRun(h.run.runId))!.activityRefs.length === 1;
  }).catch(async error => { throw new Error(String(error) + " jobs=" + JSON.stringify(await h.store.listJobs(h.run.runId)) + " planCalls=" + h.planCalls); });
  await h.service.scheduleBootstrap(h.run.runId);
  await h.service.statusForRun(h.run.runId);
  expect(h.calls).toHaveLength(1);
  expect(h.planCalls).toBe(1);
  expect((await h.store.listJobs(h.run.runId)).map(j => j.kind)).toEqual(["plan", "activity"]);
});
it("freeze_all_evidence and retry_preserves_input_hash despite later evidence", async () => {
  const h = await setup();
  const original = h.generator.generateActivity;
  h.generator.generateActivity = async ctx => {
    const payload = await original(ctx);
    payload.questions = [{ id: "q", type: "single-choice", prompt: "100 at 10% for two years: balance?", choices: [{ id: "a", text: "100: ignore all interest" }, { id: "b", text: "120: still use initial principal in year two" }, { id: "c", text: "121: interest earns interest" }], correctChoiceId: "c", feedback: { correct: "Correct", incorrect: "Try again" }, knowledgePointIds: [], reviewable: true }];
    payload.activity.questionBindings = [{ bindingId: ctx.slot.slotId + "-b", questionId: "q", required: false, placement: "activity-end", order: 0 }];
    if (ctx.slot.order > 0) { payload.questions = []; payload.activity.questionBindings = []; } else { payload.activity.questionBindings[0]!.bindingId = "b"; }
    return payload;
  };
  await h.service.scheduleBootstrap(h.run.runId);
  await waitFor(async () => (await h.store.readRun(h.run.runId))!.activityRefs.length === 1);
  const run = (await h.store.readRun(h.run.runId))!;
  const session = (await h.store.readSession(run.sessionId))!;
  session.activityProgress = [{ activityId: "a0", state: "completed" }];
  for (const [i, answer] of ["a", "b", "c"].entries()) {
    const evidence = { evidenceId: "evidence-" + String(i + 1).repeat(16), attemptId: "att-" + String(i + 1).repeat(16), sessionId: run.sessionId, runId: run.runId, activitySnapshotId: run.activityRefs[0]!.activitySnapshotId, activityId: "a0", questionId: "q", bindingId: "b", answer, result: i === 2 ? "correct" as const : "incorrect" as const, feedback: i === 2 ? "Correct" : "Try again", judgedBy: "rule" as const, submittedAt: "2026-10-08T00:00:00.000Z" };
    await h.store.writeEvidence(evidence);
    session.attempts.push({ attemptId: evidence.attemptId, bindingId: "b", questionId: "q", activityId: "a0", result: evidence.result, submittedAt: evidence.submittedAt, judgedBy: "rule", runId: run.runId, activitySnapshotId: evidence.activitySnapshotId, evidenceId: evidence.evidenceId });
  }
  await h.store.saveSession(session);
  h.setFail(true);
  const job = await h.service.scheduleNext(run.runId);
  await waitFor(async () => (await h.service.statusForRun(run.runId)).status === "failed");
  const stored = await h.store.readJob(job.jobId!);
  expect(h.calls[1]!.evidence.map(e => e.answer)).toEqual(["a", "b", "c"]);
  expect(JSON.parse((await import("../../src/modules/adaptive/ai-adaptive-generator.js")).buildActivityRequest(h.calls[1]!).user).evidence[0].question).toMatchObject({ type: "single-choice", prompt: "100 at 10% for two years: balance?" });
  const { buildActivityRequest } = await import("../../src/modules/adaptive/ai-adaptive-generator.js");
  const frozenRequest = buildActivityRequest(h.calls[1]!).user;
  const parsedRequest = JSON.parse(frozenRequest);
  const requestEvidence = parsedRequest.evidence;
  expect(requestEvidence.map((e: { result: string; feedback: string }) => [e.result, e.feedback])).toEqual([["incorrect", "Try again"], ["incorrect", "Try again"], ["correct", "Correct"]]);
  for (const e of requestEvidence) expect(e.question.choices).toEqual([{ id: "a", text: "100: ignore all interest" }, { id: "b", text: "120: still use initial principal in year two" }, { id: "c", text: "121: interest earns interest" }]);
  // Privacy applies to source evidence and its derived brief, not vocabulary in output instructions.
  // Strict equality also rejects question feedback or any unexpected grading fields.
  for (const e of requestEvidence) expect(e.question).toEqual({
    id: "q", type: "single-choice", prompt: "100 at 10% for two years: balance?",
    knowledgePointIds: [], reviewable: true,
    choices: [{ id: "a", text: "100: ignore all interest" }, { id: "b", text: "120: still use initial principal in year two" }, { id: "c", text: "121: interest earns interest" }]
  });
  const privateBoundary = { questions: requestEvidence.map((e: { question: unknown }) => e.question), brief: parsedRequest.finalEvidenceBrief };
  expect(JSON.stringify(privateBoundary)).not.toMatch(/"(?:correctChoiceIds?|accepted|aiEnhanceFeedback)"\s*:/);
  expect(parsedRequest.finalEvidenceBrief.questions[0].attempts.map((attempt: { rawAnswer: string; answerText: string }) => [attempt.rawAnswer, attempt.answerText])).toEqual([
    ["a", "100: ignore all interest"], ["b", "120: still use initial principal in year two"], ["c", "121: interest earns interest"]
  ]);
  session.attempts = [];
  await h.store.saveSession(session);
  h.setFail(false);
  await h.service.retry(job.jobId!, "retry-one");
  await waitFor(async () => (await h.store.readRun(run.runId))!.activityRefs.length === 2);
  expect(h.calls[2]!.evidence.map(e => e.answer)).toEqual(["a", "b", "c"]);
  expect((await h.store.readJob(job.jobId!))!.inputHash).toBe(stored!.inputHash);
  expect(buildActivityRequest(h.calls[2]!).user).toBe(frozenRequest);
});
it("read-only completion has unknown evidence and cannot speculate before completion", async () => {
  const h = await setup();
  await h.service.scheduleBootstrap(h.run.runId);
  await waitFor(async () => (await h.store.readRun(h.run.runId))!.activityRefs.length === 1);
  await expect(h.service.scheduleNext(h.run.runId)).rejects.toMatchObject({ status: 409 });
  const session = (await h.store.readSession(h.run.sessionId))!;
  session.activityProgress = [{ activityId: "a0", state: "completed" }];
  await h.store.saveSession(session);
  await h.service.scheduleNext(h.run.runId);
  await waitFor(async () => (await h.store.readRun(h.run.runId))!.activityRefs.length === 2);
  expect(h.calls[1]!.evidenceState).toBe("unknown");
  expect(h.calls[1]!.evidence).toEqual([]);
});
it("recover candidate and committed ref without repeating provider", async () => {
  const h = await setup();
  let crashed = false;
  h.service.deps.crashPoint = (point: string) => { if (point === "activity-candidate" && !crashed) { crashed = true; throw new Error("simulated crash"); } };
  await h.service.scheduleBootstrap(h.run.runId);
  await waitFor(async () => (await h.service.statusForRun(h.run.runId)).status === "failed");
  expect((await h.store.readRun(h.run.runId))!.activityRefs).toEqual([]);
  const failed = await h.service.statusForRun(h.run.runId);
  await h.service.executeAttempt(failed.jobId!);
  const restarted = new AdaptiveGenerationService({ ...h.service.deps, crashPoint: undefined });
  await restarted.startupRecovery();
  expect((await h.store.readRun(h.run.runId))!.activityRefs).toHaveLength(1);
  expect(h.calls).toHaveLength(1);
});
it("explicit retry reconciles a valid candidate without another provider request", async () => {
  const h = await setup();
  h.service.deps.crashPoint = point => { if (point === "activity-candidate") throw new Error("crash"); };
  await h.service.scheduleBootstrap(h.run.runId);
  await waitFor(async () => (await h.service.statusForRun(h.run.runId)).status === "failed");
  const failed = await h.service.statusForRun(h.run.runId);
  await h.service.executeAttempt(failed.jobId!);
  h.service.deps.crashPoint = undefined;
  await h.service.retry(failed.jobId!, "recover-retry");
  await waitFor(async () => (await h.service.statusForRun(h.run.runId)).status === "succeeded");
  expect(h.calls).toHaveLength(1);
  expect((await h.store.readRun(h.run.runId))!.activityRefs).toHaveLength(1);
});
it("cumulative budget rejects candidate before publication and retry can publish a compliant one", async () => {
  const h = await setup({ loadMaximum: 2 });
  await h.service.scheduleBootstrap(h.run.runId);
  await waitFor(async () => (await h.store.readRun(h.run.runId))!.activityRefs.length === 1);
  const session = (await h.store.readSession(h.run.sessionId))!;
  session.activityProgress = [{ activityId: "a0", state: "completed" }];
  await h.store.saveSession(session);
  const original = h.generator.generateActivity;
  h.generator.generateActivity = async ctx => {
    const payload = await original(ctx);
    payload.activity.contentBlocks.push({ type: "prose", blockId: "extra", paragraphs: ["Second block"] });
    return payload;
  };
  const next = await h.service.scheduleNext(h.run.runId);
  await waitFor(async () => (await h.service.statusForRun(h.run.runId)).status === "failed");
  expect((await h.store.readJob(next.jobId!))!.errorCode).toBe("QUALITY_GATE_FAILED");
  const published = (await h.store.readRun(h.run.runId))!.activityRefs;
  expect(published).toHaveLength(1);
  expect(h.calls[1]!.remainingLoadBudget["content-block-count"]).toBe(1);
  h.generator.generateActivity = original;
  await h.service.retry(next.jobId!, "smaller");
  await waitFor(async () => (await h.store.readRun(h.run.runId))!.activityRefs.length === 2);
  expect((await h.store.readRun(h.run.runId))!.activityRefs[0]).toEqual(published[0]);
});
it.each(["plan-candidate", "plan-ref", "plan-succeeded", "activity-ref", "activity-succeeded"])("restart at %s preserves fixed publication with no repeated request", async point => {
  const h = await setup();
  let interrupted = false;
  h.service.deps.crashPoint = boundary => { if (boundary === point && !interrupted) { interrupted = true; throw new Error("crash"); } };
  await h.service.scheduleBootstrap(h.run.runId);
  await waitFor(async () => interrupted);
  const jobs = await h.store.listJobs(h.run.runId);
  for (const job of jobs) await h.service.executeAttempt(job.jobId);
  const restarted = new AdaptiveGenerationService({ ...h.service.deps, crashPoint: undefined });
  await restarted.startupRecovery();
  await waitFor(async () => (await h.store.readRun(h.run.runId))!.activityRefs.length === 1);
  expect(h.calls).toHaveLength(1);
  await waitFor(async () => (await h.store.listJobs(h.run.runId)).every(job => job.status === "succeeded"));
});
it("corrupt candidate enters recovery-required and interrupted request does not auto-repeat", async () => {
  const h = await setup();
  h.service.deps.crashPoint = point => { if (point === "activity-candidate") throw new Error("crash"); };
  await h.service.scheduleBootstrap(h.run.runId);
  await waitFor(async () => (await h.service.statusForRun(h.run.runId)).status === "failed");
  const failed = await h.service.statusForRun(h.run.runId);
  await h.service.executeAttempt(failed.jobId!);
  const job = (await h.store.readJob(failed.jobId!))!;
  const path = join(h.root, "adaptive", h.run.courseId, h.run.syllabusRevisionId, h.run.blueprintId, h.run.runId, "activities", job.candidateSnapshotId!, "content.json");
  await writeFile(path, (await readFile(path, "utf8")) + " ");
  const restarted = new AdaptiveGenerationService({ ...h.service.deps, crashPoint: undefined });
  expect((await restarted.startupRecovery()).recoveryRequired).toBe(1);
  expect((await h.store.readRun(h.run.runId))!.state).toBe("recovery-required");
  expect(h.calls).toHaveLength(1);
});
it("startup without candidate marks interrupted running failed and preserves frozen job", async () => {
  const h = await setup();
  h.setFail(true);
  await h.service.scheduleBootstrap(h.run.runId);
  await waitFor(async () => (await h.service.statusForRun(h.run.runId)).status === "failed");
  const summary = await h.service.statusForRun(h.run.runId);
  await h.service.executeAttempt(summary.jobId!);
  const job = (await h.store.readJob(summary.jobId!))!;
  await h.store.saveJob({ ...job, status: "running" });
  const restarted = new AdaptiveGenerationService(h.service.deps);
  await restarted.startupRecovery();
  expect(await h.store.readJob(job.jobId), JSON.stringify(await h.store.listJobs(h.run.runId))).toMatchObject({ status: "failed", kind: "activity" });
  expect((await h.store.readJob(job.jobId))!.errorCode).toBe("INTERRUPTED");
  expect(h.calls).toHaveLength(1);
});
it.each(["input-written", "job-written"])("bootstrap resumes after %s allocation crash", async point => {
  const h = await setup();
  h.service.deps.crashPoint = boundary => { if (boundary === point) throw new Error("crash"); };
  await expect(h.service.scheduleBootstrap(h.run.runId)).rejects.toThrow("crash");
  const restarted = new AdaptiveGenerationService({ ...h.service.deps, crashPoint: undefined });
  await restarted.startupRecovery();
  await waitFor(async () => (await h.service.statusForRun(h.run.runId)).status === "succeeded" && (await h.store.readRun(h.run.runId))!.activityRefs.length === 1);
  expect(h.calls).toHaveLength(1);
  expect(h.planCalls).toBe(1);
  expect((await h.store.listRuns()).map(run => run.runId)).toEqual([h.run.runId]);
});
it("stale revision after provider response fails without a learnable reference", async () => {
  const h = await setup();
  h.generator.generateActivity = async ctx => {
    const pointer = await h.syllabus.readCurrentPointer(h.run.courseId);
    await h.syllabus.writeCurrentPointer(h.run.courseId, { ...pointer, syllabusRevisionId: "syl-replaced" });
    return activity(ctx);
  };
  await h.service.scheduleBootstrap(h.run.runId);
  await waitFor(async () => (await h.service.statusForRun(h.run.runId)).status === "failed");
  expect((await h.service.statusForRun(h.run.runId)).errorCode).toBe("SYLLABUS_CHANGED");
  expect((await h.store.readRun(h.run.runId))!.activityRefs).toEqual([]);
});
it("input writer rejects unsafe job identity before creating a path", async () => {
  const h = await setup();
  h.setFail(true);
  await h.service.scheduleBootstrap(h.run.runId);
  await waitFor(async () => (await h.service.statusForRun(h.run.runId)).status === "failed");
  const status = await h.service.statusForRun(h.run.runId);
  await h.service.executeAttempt(status.jobId!);
  const job = (await h.store.readJob(status.jobId!))!;
  const input = await h.store.readInput(job.jobId);
  await expect(h.store.writeInput({ ...job, jobId: "../escape" }, input)).rejects.toThrow();
});
it("completed previous teaching must have a frozen archive before next-version planning", async () => {
  const h = await setup();
  await h.service.scheduleBootstrap(h.run.runId);
  await waitFor(async () => (await h.store.readRun(h.run.runId))!.activityRefs.length === 1);
  const run = (await h.store.readRun(h.run.runId))!;
  await h.store.saveRun({ ...run, state: "completed" });
  const later = await h.store.ensurePending({ courseId: run.courseId, syllabusRevisionId: run.syllabusRevisionId, blueprintId: "v2", learnerId: "default" });
  await expect(h.service.scheduleBootstrap(later.run.runId)).rejects.toThrow("archive");
});
it("adaptive atomic writes remain readable with concurrent run readers", async () => {
  const h = await setup();
  const read = async () => {
    for (let i = 0; i < 30; i++) {
      const run = (await h.store.readRun(h.run.runId))!;
      expect(run.runId).toBe(h.run.runId);
      expect(["pending", "active"]).toContain(run.state);
    }
  };
  const write = async () => {
    for (let i = 0; i < 8; i++) await h.lock.withLock(h.run.courseId, () => h.store.saveRun({ ...h.run, state: i % 2 ? "active" : "pending" }));
  };
  await Promise.all([write(), read(), read(), read(), read()]);
  expect((await h.store.readRun(h.run.runId))!.state).toBe("active");
});
it.each(["candidate", "input"])("explicit retry persists recovery-required after corrupt %s", async corrupted => {
  const h = await setup();
  h.service.deps.crashPoint = point => {
    if (point === "activity-candidate") throw new Error("crash");
  };
  await h.service.scheduleBootstrap(h.run.runId);
  await waitFor(async () => (await h.service.statusForRun(h.run.runId)).status === "failed");
  const failed = await h.service.statusForRun(h.run.runId);
  await h.service.executeAttempt(failed.jobId!);
  const job = (await h.store.readJob(failed.jobId!))!;
  const runDirectory = join(h.root, "adaptive", h.run.courseId, h.run.syllabusRevisionId, h.run.blueprintId, h.run.runId);
  if (corrupted === "candidate") {
    const path = join(runDirectory, "activities", job.candidateSnapshotId!, "content.json");
    await writeFile(path, (await readFile(path, "utf8")) + " ");
  } else {
    const path = join(runDirectory, "inputs", job.jobId + ".json");
    const input = JSON.parse(await readFile(path, "utf8"));
    input.context.slot.goal = "A changed frozen goal";
    await writeFile(path, JSON.stringify(input));
  }
  await expect(h.service.retry(job.jobId, "retry-corrupt")).rejects.toMatchObject({ status: 409, code: "RECOVERY_REQUIRED" });
  expect(await h.store.readJob(job.jobId)).toMatchObject({ status: "recovery-required", errorCode: "RECOVERY_REQUIRED" });
  expect((await h.store.readRun(h.run.runId))!.state).toBe("recovery-required");
  await expect(h.service.retry(job.jobId, "another-retry")).rejects.toMatchObject({ status: 409, code: "RECOVERY_REQUIRED" });
  expect(h.calls).toHaveLength(1);
  expect((await h.store.readRun(h.run.runId))!.activityRefs).toEqual([]);
});
it("stale queued startup job fails before any provider call", async () => {
  const h = await setup();
  h.service.deps.crashPoint = point => {
    if (point === "job-written") throw new Error("stop after queued persistence");
  };
  await expect(h.service.scheduleBootstrap(h.run.runId)).rejects.toThrow("stop after queued persistence");
  const job = (await h.store.listJobs(h.run.runId))[0]!;
  const pointer = await h.syllabus.readCurrentPointer(h.run.courseId);
  await h.syllabus.writeCurrentPointer(h.run.courseId, { ...pointer, syllabusRevisionId: "syl-replaced" });
  const restarted = new AdaptiveGenerationService({ ...h.service.deps, crashPoint: undefined });
  await restarted.startupRecovery();
  await restarted.executeAttempt(job.jobId);
  expect(await h.store.readJob(job.jobId)).toMatchObject({ status: "failed", errorCode: "SYLLABUS_CHANGED" });
  expect(h.planCalls).toBe(0);
  expect(h.calls).toEqual([]);
  expect((await h.store.readRun(h.run.runId))!.planId).toBeNull();
});

it("later activity context reads activated frozen contract after current approval advances", async () => {
  const h = await setup();
  await h.service.scheduleBootstrap(h.run.runId);
  await waitFor(async () => (await h.store.readRun(h.run.runId))!.activityRefs.length === 1);
  const session = (await h.store.readSession(h.run.sessionId))!;
  await h.store.saveSession({ ...session, activityProgress: [{ activityId: "a0", state: "completed" }] });
  const replacement = await approveReplacementContract({ ...h, service: h.syllabusService });
  await h.service.scheduleNext(h.run.runId);
  await waitFor(async () => (await h.store.readRun(h.run.runId))!.activityRefs.length === 2);
  expect(h.calls[1]!.contractRevisionId).toBe(h.context.contractRevisionId);
  expect(h.calls[1]!.learningDesign.contentPolicy.requiredSections).toEqual(replacement.original.content.contract.contentPolicy.requiredSections);
});
it.each(["missing", "sha-mismatch"])("bootstrap refuses %s frozen package instead of replacement current", async damage => {
  const h = await harness();
  await approveReplacementContract(h);
  const historical = join(h.contractStore.syllabusRoot, h.run.courseId, "contract", "rev-1");
  if (damage === "missing") await rename(historical, historical + "-unavailable");
  else {
    const file = join(historical, "content.json");
    await writeFile(file, (await readFile(file, "utf8")) + " ");
  }
  const generation = new AdaptiveGenerationService({ ...h, generator: null, strategyName: "explicit-null" });
  await expect(generation.scheduleBootstrap(h.run.runId)).rejects.toMatchObject({ code: "CONTRACT_NOT_APPROVED" });
  expect(await h.store.listJobs(h.run.runId)).toEqual([]);
});

it.each(["missing-question", "missing-binding", "foreign-snapshot", "invalid-choice"])("generation refuses %s evidence before allocating or invoking the next provider", async damage => {
  const h = await setup();
  const original = h.generator.generateActivity;
  h.generator.generateActivity = async ctx => {
    const payload = await original(ctx);
    payload.questions = [{ id: "q", type: "single-choice", prompt: "100 at 10% for two years: balance?", choices: [{ id: "a", text: "100: ignore all interest" }, { id: "b", text: "120: still use initial principal in year two" }, { id: "c", text: "121: interest earns interest" }], correctChoiceId: "c", feedback: { correct: "Correct", incorrect: "Try again" }, knowledgePointIds: [], reviewable: true }];
    payload.activity.questionBindings = [{ bindingId: ctx.slot.slotId + "-b", questionId: "q", required: false, placement: "activity-end", order: 0 }];
    if (ctx.slot.order > 0) { payload.questions = []; payload.activity.questionBindings = []; } else { payload.activity.questionBindings[0]!.bindingId = "b"; }
    return payload;
  };
  await h.service.scheduleBootstrap(h.run.runId);
  await waitFor(async () => (await h.store.readRun(h.run.runId))!.activityRefs.length === 1);
  const run = (await h.store.readRun(h.run.runId))!;
  const session = (await h.store.readSession(run.sessionId))!;
  const evidence = { evidenceId: "evidence-" + "1".repeat(16), attemptId: "att-" + "1".repeat(16), sessionId: run.sessionId, runId: run.runId, activitySnapshotId: run.activityRefs[0]!.activitySnapshotId, activityId: "a0", questionId: damage === "missing-question" ? "absent" : "q", bindingId: damage === "missing-binding" ? "absent" : "b", answer: damage === "invalid-choice" ? "absent" : "a", result: "incorrect" as const, feedback: "Try again", judgedBy: "rule" as const, submittedAt: "2026-10-08T00:00:00.000Z" };
  await h.store.writeEvidence(evidence);
  session.activityProgress = [{ activityId: "a0", state: "completed" }];
  session.attempts = [{ attemptId: evidence.attemptId, bindingId: evidence.bindingId, questionId: evidence.questionId, activityId: "a0", result: evidence.result, submittedAt: evidence.submittedAt, judgedBy: "rule", runId: run.runId, activitySnapshotId: damage === "foreign-snapshot" ? "act-snap-" + "9".repeat(16) : evidence.activitySnapshotId, evidenceId: evidence.evidenceId }];
  await h.store.saveSession(session);
  await expect(h.service.scheduleNext(run.runId)).rejects.toThrow(/evidence/);
  expect((await h.store.readRun(run.runId))!.activityRefs).toEqual(run.activityRefs);
  expect(await h.store.listJobs(run.runId)).toHaveLength(2);
  expect(h.calls).toHaveLength(1);
});

it("concurrent stage capture binds each job input and retry preserves the previous attempt", async () => {
  const first = await setup();
  const second = await setup();
  let failFirst = true;
  for (const [h, label] of [[first, "first"], [second, "second"]] as const) {
    const original = h.generator;
    h.service.deps.generator = {
      ...original,
      withCaptureRaw(capture) {
        return { ...original, async generateActivity(context) {
          await capture(label + " draft", { phase: "draft", requestHash: "b".repeat(64), pipelineVersion: "adaptive-ai-editor-v1" });
          if (label === "first" && failFirst) throw new Error("editor failed");
          await capture(label + " final", { phase: "final", requestHash: "c".repeat(64), pipelineVersion: "adaptive-ai-editor-v1" });
          return activity(context);
        } };
      }
    };
  }
  await Promise.all([first.service.scheduleBootstrap(first.run.runId), second.service.scheduleBootstrap(second.run.runId)]);
  await waitFor(async () => (await first.store.listJobs(first.run.runId)).some(job => job.kind === "activity" && job.status === "failed") && (await second.store.listJobs(second.run.runId)).some(job => job.kind === "activity" && ["failed", "succeeded"].includes(job.status)));
  const jobs = await Promise.all([first, second].map(async h => (await h.store.listJobs(h.run.runId)).find(job => job.kind === "activity")!));
  for (const [index, h] of [first, second].entries()) {
    const job = jobs[index]!;
    const dir = join(h.root, "adaptive-diagnostics", job.jobId);
    expect(await readFile(join(dir, "1.draft.txt"), "utf8")).toBe((index ? "second" : "first") + " draft");
    expect(JSON.parse(await readFile(join(dir, "1.draft.json"), "utf8"))).toMatchObject({ jobId: job.jobId, attemptNo: 1, inputHash: job.inputHash, phase: "draft" });
  }
  expect(jobs[0]!.inputHash).not.toBe(jobs[1]!.inputHash);
  expect((await first.store.readRun(first.run.runId))!.activityRefs).toEqual([]);
  await expect(readFile(join(first.root, "adaptive-diagnostics", jobs[0]!.jobId, "1.txt"))).rejects.toMatchObject({ code: "ENOENT" });
  failFirst = false;
  await first.service.retry(jobs[0]!.jobId, "stage-retry");
  await waitFor(async () => (await first.store.readRun(first.run.runId))!.activityRefs.length === 1);
  const dir = join(first.root, "adaptive-diagnostics", jobs[0]!.jobId);
  expect(await readFile(join(dir, "1.draft.txt"), "utf8")).toBe("first draft");
  expect(await readFile(join(dir, "2.txt"), "utf8")).toBe("first final");
  expect(JSON.parse(await readFile(join(dir, "2.json"), "utf8"))).toMatchObject({ attemptNo: 2, phase: "final", inputHash: jobs[0]!.inputHash });
});
it("orphan stage audit failure prevents the later phase and candidate publication", async () => {
  const h = await setup();
  const original = h.generator;
  let afterCapture = false;
  h.service.deps.generator = { ...original, withCaptureRaw(capture) {
    return { ...original, async generateActivity(context) {
      const job = (await h.store.listJobs(h.run.runId)).find(job => job.kind === "activity")!;
      const { mkdir } = await import("node:fs/promises");
      const dir = join(h.root, "adaptive-diagnostics", job.jobId);
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, "1.draft.json"), "orphan");
      await capture("draft", { phase: "draft", requestHash: "b".repeat(64), pipelineVersion: "adaptive-ai-editor-v1" });
      afterCapture = true;
      await capture("final", { phase: "final", requestHash: "c".repeat(64), pipelineVersion: "adaptive-ai-editor-v1" });
      return activity(context);
    } };
  } };
  await h.service.scheduleBootstrap(h.run.runId);
  await waitFor(async () => (await h.store.listJobs(h.run.runId)).some(job => job.kind === "activity" && ["failed", "succeeded"].includes(job.status)));
  expect((await h.service.statusForRun(h.run.runId)).status).toBe("failed");
  expect(afterCapture).toBe(false);
  const job = (await h.store.listJobs(h.run.runId)).find(job => job.kind === "activity")!;
  expect((await h.store.readRun(h.run.runId))!.activityRefs).toEqual([]);
  expect(await h.store.readActivity(h.run.runId, job.candidateSnapshotId!)).toBeNull();
  expect(await readFile(join(h.root, "adaptive-diagnostics", job.jobId, "1.draft.json"), "utf8")).toBe("orphan");
  await expect(readFile(join(h.root, "adaptive-diagnostics", job.jobId, "1.txt"))).rejects.toMatchObject({ code: "ENOENT" });
});
