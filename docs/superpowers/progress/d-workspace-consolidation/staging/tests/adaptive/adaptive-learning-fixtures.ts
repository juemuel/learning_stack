import { AdaptiveGenerationService } from "../../src/modules/adaptive/adaptive-generation-service.js";
import { AdaptiveLearningService } from "../../src/modules/adaptive/adaptive-learning-service.js";
import { activitySnapshotSchema, versionTeachingPlanSchema } from "../../src/shared/adaptive-contracts.js";
import type { Question } from "../../src/shared/version-contracts.js";
import { harness } from "./adaptive-fixtures.js";
export async function learningHarness(type: Question["type"] = "short-answer") {
  const h = await harness();
  const plan = versionTeachingPlanSchema.parse({ planId: "plan-" + "1".repeat(16), identity: h.context.identity, slots: [0, 1].map(order => ({ slotId: "a" + order, order, title: "Step " + order, goal: h.context.blueprint.learningGoal, dependsOn: order ? ["a0"] : [], requiredCoverage: [h.context.blueprint.learningGoal], requiredSections: [] })), requiredCoverage: [h.context.blueprint.learningGoal], inputHash: "f".repeat(64), generatedAt: "2026-10-08T00:00:00.000Z" });
  await h.store.writePlan(h.run.runId, plan);
  const common = { id: "q", prompt: "What is the balance?", feedback: { correct: "Correct", incorrect: "Interest earns interest" }, knowledgePointIds: [], reviewable: true };
  const choices = Array.from({ length: 10 }, (_, i) => ({ id: "c" + i, text: "Choice " + i }));
  const question = type === "short-answer" ? { ...common, type, accepted: { values: ["121"], normalize: "trim" }, aiEnhanceFeedback: false }
    : type === "single-choice" ? { ...common, type, choices, correctChoiceId: "c0" }
    : type === "multiple-choice" ? { ...common, type, choices, correctChoiceIds: choices.map(choice => choice.id) }
    : type === "self-check" ? { ...common, type, rubric: ["Explain compounding"] }
    : { ...common, type, hints: ["Recall compounding"] };
  const reading = type === "self-check" || type === "recall-prompt";
  const snapshot = activitySnapshotSchema.parse({ activitySnapshotId: "act-snap-" + "2".repeat(16), identity: h.context.identity, runId: h.run.runId, planId: plan.planId, slotId: "a0", activity: { id: "a0", title: "First", kind: "reading", purpose: "Learn", contentBlocks: [{ type: "prose", blockId: "body", paragraphs: ["Example"] }], questionBindings: [{ bindingId: "b", questionId: "q", required: !reading, placement: "activity-end", order: 0 }], completionRule: { type: reading ? "content-read" : "required-questions-correct" } }, questions: [question], coveredGoals: plan.requiredCoverage, teachingSummary: "Compound interest", provenance: { jobId: "adapt-job-" + "3".repeat(16), inputHash: "f".repeat(64), strategy: "explicit-fixture", generatedAt: plan.generatedAt, validation: { gateVersion: "test", structural: "passed", semantic: "not-run", checkedAt: plan.generatedAt } } });
  await h.store.writeActivityCandidate(snapshot);
  await h.store.saveRun({ ...h.run, state: "active", planId: plan.planId, activityRefs: [{ slotId: "a0", activitySnapshotId: snapshot.activitySnapshotId, inputHash: snapshot.provenance.inputHash, jobId: snapshot.provenance.jobId }] });
  const generation = new AdaptiveGenerationService({ ...h, generator: null, strategyName: "explicit-null" });
  const learningService = new AdaptiveLearningService({ ...h, generation });
  return { ...h, plan, snapshot, generation, learningService };
}
