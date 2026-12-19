import { join } from "node:path";
import { AdaptiveGenerationService } from "../../src/modules/adaptive/adaptive-generation-service.js";
import { AdaptiveLearningService } from "../../src/modules/adaptive/adaptive-learning-service.js";
import { ReviewStore } from "../../src/modules/review/review-store.js";
import { VersionStore } from "../../src/modules/generation/version-store.js";
import { activitySnapshotSchema, versionTeachingPlanSchema } from "../../src/shared/adaptive-contracts.js";
import { harness } from "./adaptive-fixtures.js";

export async function completionHarness(options: { loadMaximum?: number; loadRules?: import("../../src/modules/adaptive/adaptive-generator.js").PlanContext["learningDesign"]["contentPolicy"]["loadRules"]; missingCoverage?: boolean; missingSections?: boolean } = {}) {
  const h = await harness(options);
  const sections = [...new Set([...h.context.learningDesign.contentPolicy.requiredSections, ...h.context.teachingNorms.requiredContentSections])];
  const plan = versionTeachingPlanSchema.parse({
    planId: "plan-" + "1".repeat(16), identity: h.context.identity,
    slots: [0, 1].map(order => ({ slotId: "a" + order, order, title: "Step " + order,
      goal: h.context.blueprint.learningGoal, dependsOn: order ? ["a0"] : [],
      requiredCoverage: [h.context.blueprint.learningGoal], requiredSections: order ? [] : sections })),
    requiredCoverage: [h.context.blueprint.learningGoal], inputHash: "f".repeat(64), generatedAt: "2026-10-08T00:00:00.000Z"
  });
  await h.store.writePlan(h.run.runId, plan);
  const snapshots = plan.slots.map((slot, index) => activitySnapshotSchema.parse({
    activitySnapshotId: "act-snap-" + String(index + 2).repeat(16), identity: h.context.identity,
    runId: h.run.runId, planId: plan.planId, slotId: slot.slotId,
    activity: { id: slot.slotId, title: slot.title, kind: "reading", purpose: slot.goal,
      contentBlocks: [{ type: "prose", blockId: "body" + index, paragraphs: ["Example", ...(options.missingSections ? [] : slot.requiredSections)] }],
      questionBindings: [{ bindingId: "b" + index, questionId: "q" + index, required: false, placement: "activity-end", order: 0 }],
      completionRule: { type: "content-read" } },
    questions: [{ id: "q" + index, type: "short-answer", prompt: "What is the balance?",
      feedback: { correct: "Correct", incorrect: "Interest earns interest" }, knowledgePointIds: [], reviewable: true,
      accepted: { values: ["121"], normalize: "trim" }, aiEnhanceFeedback: false }],
    coveredGoals: options.missingCoverage ? [] : plan.requiredCoverage, teachingSummary: "Compound interest",
    provenance: { jobId: "adapt-job-" + String(index + 4).repeat(16), inputHash: "f".repeat(64),
      strategy: "explicit-fixture", generatedAt: plan.generatedAt,
      validation: { gateVersion: "test", structural: "passed", semantic: "not-run", checkedAt: plan.generatedAt } }
  }));
  for (const snapshot of snapshots) await h.store.writeActivityCandidate(snapshot);
  await h.store.saveRun({ ...h.run, state: "active", planId: plan.planId,
    activityRefs: snapshots.map(snapshot => ({ slotId: snapshot.slotId, activitySnapshotId: snapshot.activitySnapshotId,
      inputHash: snapshot.provenance.inputHash, jobId: snapshot.provenance.jobId })) });
  const session = (await h.store.readSession(h.run.sessionId))!;
  await h.store.saveSession({ ...session, activityProgress: [{ activityId: "a0", state: "completed" }, { activityId: "a1", state: "completed" }] });
  const generation = new AdaptiveGenerationService({ ...h, generator: null, strategyName: "explicit-null" });
  const review = new ReviewStore(join(h.root, "review"));
  const versions = new VersionStore(join(h.root, "versions"), join(h.root, "quarantine"));
  const learningService = new AdaptiveLearningService({ ...h, generation, review });
  return { ...h, plan, snapshots, generation, review, versions, learningService };
}
