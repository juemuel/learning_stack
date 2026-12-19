import type { ActivityContext, AdaptiveGenerationStrategy, PlanContext } from "../../src/modules/adaptive/adaptive-generator.js";
/** Deterministic protocol fixture, NOT an AI teaching-quality sample. */
export class ProtocolProvider implements AdaptiveGenerationStrategy {
  plans = 0;
  inputs: ActivityContext[] = [];
  constructor(readonly count = 3) {}
  async plan(context: PlanContext) {
    this.plans++;
    return { slots: Array.from({ length: this.count }, (_, order) => ({ slotId: `step-${order}`, order,
      title: `协议夹具步骤 ${order + 1}`, goal: context.blueprint.learningGoal,
      dependsOn: order ? [`step-${order - 1}`] : [], requiredCoverage: [context.blueprint.learningGoal],
      requiredSections: order ? [] : [...new Set([...context.learningDesign.contentPolicy.requiredSections, ...context.teachingNorms.requiredContentSections])] })),
      requiredCoverage: [context.blueprint.learningGoal] };
  }
  async generateActivity(context: ActivityContext) {
    this.inputs.push(context);
    const id = context.slot.slotId;
    const repair = context.evidence.some(item => item.result === "incorrect");
    const reading = context.slot.order === 1;
    return { activity: { id, title: context.slot.title, kind: "reading" as const, purpose: context.slot.goal,
      contentBlocks: [
        { type: "prose" as const, blockId: id + "-body", paragraphs: ["Explicit fake protocol fixture", ...context.slot.requiredSections, repair ? "余额表修复：第二年按 110 计息，余额 121。" : "正确路径：继续比较复利增长。"] },
        { type: "table" as const, blockId: id + "-table", headers: ["年份", "余额"], rows: [["0", "100"], ["1", "110"], ["2", "121"]] },
        { type: "formula" as const, blockId: id + "-formula", latex: "B_n = 100(1+0.1)^n" },
        { type: "callout" as const, blockId: id + "-note", tone: "tip" as const, text: "利息也会产生利息。" }
      ], questionBindings: reading ? [] : [{ bindingId: id + "-binding", questionId: id + "-question", placement: context.slot.order ? "activity-end" as const : { anchorBlockId: id + "-table" }, required: true, order: 0 }],
      completionRule: { type: reading ? "content-read" as const : "required-questions-correct" as const } },
      questions: reading ? [] : [{ id: id + "-question", type: "single-choice" as const, prompt: "100 元年利率 10%，两年后余额？",
        choices: [{ id: "right", text: "121 元" }, { id: "wrong", text: "120 元：仍按初始本金计息" }], correctChoiceId: "right",
        feedback: { correct: "正确：利息再计息。", incorrect: "第二年本金应为 110。" }, knowledgePointIds: [], reviewable: true }],
      coveredGoals: context.slot.requiredCoverage, teachingSummary: "Explicit fake protocol fixture: " + (repair ? "balance-table repair" : "correct continuation") };
  }
}
