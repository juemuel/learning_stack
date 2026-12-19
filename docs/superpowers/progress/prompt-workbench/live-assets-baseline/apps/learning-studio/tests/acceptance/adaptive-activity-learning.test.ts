import { readdir, readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve, join } from "node:path";
import { expect, it } from "vitest";
import { httpHarness, ProtocolProvider } from "./adaptive-http-fixture.js";
async function legacyHashes() {
  const root = resolve("../../data");
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  return Object.fromEntries(await Promise.all(entries.filter(entry => entry.isFile()).map(async entry => {
    const path = join(entry.parentPath, entry.name);
    return [path, createHash("sha256").update(await readFile(path)).digest("hex")];
  })));
}
it("adaptive activation completes every planned slot, archives actual questions, reviews and bootstraps next version", async () => {
  const before = await legacyHashes();
  const h = await httpHarness(undefined, { observeGeneration: true });
  expect((await h.activate()).status).toBe(200);
  await h.waitForGenerationIdle();
  let view = await h.view(); expect(view.activities).toHaveLength(1);
  expect(h.provider!.plans).toBe(1); expect(h.provider!.inputs).toHaveLength(1);
  for (let i = 0; i < 3; i++) await h.view();
  expect(h.provider!.inputs).toHaveLength(1);
  const sessionId = view.session.sessionId;
  expect((await h.request(`/api/learning/sessions/${sessionId}/complete-version`, undefined, "too-early")).status).toBe(409);
  for (let order = 0; order < 3; order++) {
    view = await h.view(); expect(view.activities).toHaveLength(order + 1);
    const id = `step-${order}`;
    const source = view.activitySources.find((entry: { activityId: string }) => entry.activityId === id).source;
    const path = order === 1 ? `activities/${id}/complete` : `question-bindings/${id}-binding/attempts`;
    const body = { activitySnapshotId: source.activitySnapshotId, ...(order === 1 ? {} : { answer: "right" }) };
    expect((await h.request(`/api/learning/sessions/${sessionId}/${path}`, body, `step-${order}`)).status).toBe(200);
    await h.waitForGenerationIdle();
  }
  expect(h.provider!.inputs[2]!.evidence.map(item => item.result)).toEqual(["correct"]);
  const complete = await h.request(`/api/learning/sessions/${sessionId}/complete-version`, undefined, "complete");
  expect(complete.status).toBe(200); expect(complete.body.nextBlueprintId).toBe("v2");
  await h.waitForGenerationIdle();
  const run = (await h.store.listRuns()).find(run => run.sessionId === sessionId)!;
  expect(run.state).toBe("completed"); expect(run.completionArchiveId).not.toBeNull();
  const session = (await h.store.readSession(sessionId))!;
  expect(session.attempts).toHaveLength(2);
  const queue = await h.request(`/api/review/courses/${h.courseId}/queue`);
  expect(queue.body.entries).toHaveLength(2);
  const review = await h.request("/api/review/sessions", { courseId: h.courseId, mode: "review" }, "review");
  const rv = (await h.request(`/api/review/sessions/${review.body.session.reviewSessionId}`)).body;
  expect(rv.questionItems[0].question.prompt).toBe("100 元年利率 10%，两年后余额？");
  expect((await h.request(`/api/review/sessions/${rv.session.reviewSessionId}/items/${rv.session.items[0].itemId}/attempts`, { answer: "right" })).status).toBe(200);
  expect(await h.store.listRuns()).toHaveLength(2);
  expect((await h.request(`/api/courses/${h.courseId}/versions`)).body.versions[0].completed).toBe(true);
  expect(await legacyHashes()).toEqual(before);
});
// The independently approved FakeOutline fixture freezes the same V2 goal for both routes.
const v2FixtureGoal = "能独立完成一轮与课程目标直接相关的核心练习，并在关键处说明每一步的理由。";
it.each([
  { name: "correct", wrong: false, evidence: ["correct"], paragraph: "正确路径：继续比较复利增长。" },
  { name: "wrong then correct", wrong: true, evidence: ["incorrect", "correct"], paragraph: "余额表修复：第二年按 110 计息，余额 121。" }
])("V2 protocol $name keeps the frozen goal and exact facts while publishing its successor", async ({ wrong, evidence, paragraph }) => {
  const h = await httpHarness(new ProtocolProvider(2), { observeGeneration: true });
  expect((await h.activate()).status).toBe(200);
  await h.waitForGenerationIdle();
  const first = await h.view(); expect(first.activities).toHaveLength(1);
  const firstSessionId = first.session.sessionId;
  expect((await h.request(`/api/learning/sessions/${firstSessionId}/question-bindings/step-0-binding/attempts`,
    { answer: "right", activitySnapshotId: first.activitySources[0].source.activitySnapshotId }, "v1-answer")).status).toBe(200);
  await h.waitForGenerationIdle();
  const firstReady = await h.view(); expect(firstReady.activities).toHaveLength(2);
  expect((await h.request(`/api/learning/sessions/${firstSessionId}/activities/step-1/complete`,
    { activitySnapshotId: firstReady.activitySources[1].source.activitySnapshotId }, "v1-reading")).status).toBe(200);
  expect((await h.request(`/api/learning/sessions/${firstSessionId}/complete-version`, undefined, "v1-complete")).status).toBe(200);
  await h.waitForGenerationIdle();
  const v2 = (await h.store.listRuns()).find(run => run.blueprintId === "v2")!;
  const readV2 = async () => (await h.request(`/api/learning/sessions/${v2.sessionId}`)).body;
  const view = await readV2(); expect(view.activities).toHaveLength(1);
  const url = `/api/learning/sessions/${view.session.sessionId}/question-bindings/step-0-binding/attempts`;
  const activitySnapshotId = view.activitySources[0].source.activitySnapshotId;
  if (wrong) expect((await h.request(url, { answer: "wrong", activitySnapshotId }, "wrong")).status).toBe(200);
  expect((await h.request(url, { answer: "right", activitySnapshotId }, "right")).status).toBe(200);
  await h.waitForGenerationIdle();
  const next = await readV2(); expect(next.activities).toHaveLength(2);
  const context = h.provider!.inputs.find(input => input.identity.blueprintId === "v2" && input.slot.order === 1)!;
  expect(context.evidence.map(item => item.result)).toEqual(evidence);
  expect(next.activities[1].contentBlocks[0].paragraphs).toContain(paragraph);
  expect(context.blueprint.learningGoal).toBe(v2FixtureGoal);
  expect(context.slot.requiredCoverage).toEqual([v2FixtureGoal]);
});
