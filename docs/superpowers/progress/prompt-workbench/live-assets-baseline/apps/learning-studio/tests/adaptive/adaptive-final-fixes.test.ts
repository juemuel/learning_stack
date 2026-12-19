import { expect, it } from "vitest";
import { harness, activity, waitFor } from "./adaptive-fixtures.js";
import { validatePlan, validateActivity, remainingLoadBudget } from "../../src/modules/adaptive/adaptive-quality-gate.js";
import { AdaptiveGenerationService } from "../../src/modules/adaptive/adaptive-generation-service.js";
import { AdaptiveLearningService } from "../../src/modules/adaptive/adaptive-learning-service.js";
import { FakeAdaptiveGenerator, type ActivityContext } from "../../src/modules/adaptive/adaptive-generator.js";
import { buildActivityRequest } from "../../src/modules/adaptive/ai-adaptive-generator.js";

it("plan cannot allocate more required slots than the finite block maximum", async () => {
  const h = await harness({ loadMaximum: 2 });
  const output = await new FakeAdaptiveGenerator().plan(h.context);
  output.slots = Array.from({ length: 3 }, (_, order) => ({ ...output.slots[0]!, slotId: "s" + order, order, dependsOn: order ? ["s" + (order - 1)] : [] }));
  expect(validatePlan(h.context, output).ok).toBe(false);
  let bodyCalls = 0;
  const generation = new AdaptiveGenerationService({ ...h, strategyName: "explicit-fake", generator: { plan: async () => output, generateActivity: async ctx => { bodyCalls++; return activity(ctx); } } });
  await generation.scheduleBootstrap(h.run.runId);
  await waitFor(async () => (await generation.statusForRun(h.run.runId)).status === "failed");
  expect((await h.store.readRun(h.run.runId))!.activityRefs).toEqual([]);
  expect((await h.store.readRun(h.run.runId))!.planId).toBeNull();
  expect(bodyCalls).toBe(0);
});
it.each([[1, 3], [3, 1], [1, null], [null, 1]])("duplicate maxima %j use the strict finite cap in generation", async (first, last) => {
  const h = await harness();
  h.context.learningDesign.contentPolicy.loadRules = [first, last].map(maximum => ({ metric: "content-block-count", target: "contentBlocks", maximum, unit: "blocks" }));
  expect(remainingLoadBudget(h.context, [] )["content-block-count"]).toBe(1);
});
it.each([2, 3])("publication reserves one block for each of %i required slots even with historical frozen budget", async count => {
  const h = await harness({ loadMaximum: count });
  const output = await new FakeAdaptiveGenerator().plan(h.context);
  output.slots = Array.from({ length: count }, (_, order) => ({ ...output.slots[0]!, slotId: "s" + order, order, dependsOn: order ? ["s" + (order - 1)] : [] }));
  const ctx: ActivityContext = { ...h.context, runId: h.run.runId, slot: output.slots[0]!, plan: { ...output, planId: "plan-" + "1".repeat(16), identity: h.context.identity, inputHash: "f".repeat(64), generatedAt: "2026-10-08T00:00:00.000Z" }, history: [], evidence: [], evidenceState: "unknown", remainingLoadBudget: { "content-block-count": count } };
  const payload = activity(ctx);
  payload.activity.contentBlocks.push({ type: "prose", blockId: "extra", paragraphs: ["More"] });
  expect((await validateActivity(ctx, payload)).ok).toBe(false);
});
it("a rejected greedy first candidate retries its same frozen budget and can complete every slot", async () => {
  const h = await harness({ loadMaximum: 2 });
  let greedy = true;
  const seen: ActivityContext[] = [];
  const generator = new FakeAdaptiveGenerator();
  generator.plan = async ctx => ({ slots: [0, 1].map(order => ({ slotId: "s" + order, order, title: "Step", goal: ctx.blueprint.learningGoal, dependsOn: order ? ["s0"] : [], requiredCoverage: [ctx.blueprint.learningGoal], requiredSections: order ? [] : ctx.learningDesign.contentPolicy.requiredSections })), requiredCoverage: [ctx.blueprint.learningGoal] });
  generator.generateActivity = async ctx => { seen.push(ctx); const payload = activity(ctx); if (greedy) payload.activity.contentBlocks.push({ type: "prose", blockId: "extra", paragraphs: ["More"] }); return payload; };
  const generation = new AdaptiveGenerationService({ ...h, generator, strategyName: "explicit-fake" });
  const learning = new AdaptiveLearningService({ ...h, generation });
  await generation.scheduleBootstrap(h.run.runId);
  await waitFor(async () => (await generation.statusForRun(h.run.runId)).status === "failed");
  const rejected = (await generation.statusForRun(h.run.runId)).jobId!;
  const hash = (await h.store.readJob(rejected))!.inputHash;
  expect((await h.store.readRun(h.run.runId))!.activityRefs).toEqual([]);
  expect(JSON.parse(buildActivityRequest(seen[0]!).user).remainingLoadBudget["content-block-count"]).toBe(1);
  greedy = false;
  await generation.retry(rejected, "compliant");
  await waitFor(async () => (await h.store.readRun(h.run.runId))!.activityRefs.length === 1);
  expect((await h.store.readJob(rejected))!.inputHash).toBe(hash);
  expect(seen[1]!.remainingLoadBudget).toEqual(seen[0]!.remainingLoadBudget);
  for (let order = 0; order < 2; order++) {
    await waitFor(async () => (await h.store.readRun(h.run.runId))!.activityRefs.length > order);
    const run = (await h.store.readRun(h.run.runId))!;
    await learning.completeActivity(run.sessionId, "s" + order, "read" + order, run.activityRefs[order]!.activitySnapshotId);
  }
  expect(await learning.completeVersion(h.run.sessionId, "finish")).toMatchObject({ completed: true });
  await waitFor(async () => (await Promise.all((await h.store.listRuns()).map(run => h.store.listJobs(run.runId)))).flat().every(job => job.status !== "queued" && job.status !== "running"));
});
