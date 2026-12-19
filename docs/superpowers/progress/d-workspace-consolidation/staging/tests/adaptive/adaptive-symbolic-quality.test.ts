import { expect, it } from "vitest";
import { harness, activity } from "./adaptive-fixtures.js";
import { FakeAdaptiveGenerator, type ActivityContext } from "../../src/modules/adaptive/adaptive-generator.js";
import { validateActivity } from "../../src/modules/adaptive/adaptive-quality-gate.js";

async function candidate(prompt: string, values: string[], options: { interactionRules?: string[]; table?: boolean; readOnly?: boolean } = {}) {
  const h = await harness();
  h.context.learningDesign.assessment.formats = ["short-answer"];
  const plan = await new FakeAdaptiveGenerator().plan(h.context);
  const ctx: ActivityContext = { ...h.context, runId: h.run.runId, slot: plan.slots[0]!, plan: { ...plan, planId: "plan-" + "1".repeat(16), identity: h.context.identity, inputHash: "1".repeat(64), generatedAt: "2026-10-09T00:00:00.000Z" }, history: [], evidence: [], evidenceState: "unknown", remainingLoadBudget: {} };
  if (options.interactionRules) ctx.teachingNorms.interactionRules = options.interactionRules;
  const payload = activity(ctx);
  if (options.table) payload.activity.contentBlocks.push({ type: "table", blockId: "classification-table", headers: ["对象", "属性一", "属性二"], rows: [["符号A", "类别X", "类别Y"]] });
  payload.questions = [{ id: "q", type: "short-answer", prompt, accepted: { normalize: "trim", values }, aiEnhanceFeedback: false, feedback: { correct: "按规则分类", incorrect: "回看分类规则" }, knowledgePointIds: [], reviewable: true }];
  payload.activity.questionBindings = [{ bindingId: "b", questionId: "q", required: true, placement: "activity-end", order: 0 }];
  payload.activity.completionRule = { type: "required-questions-correct" };
  if (options.readOnly) {
    payload.questions = [];
    payload.activity.questionBindings = [];
    payload.activity.completionRule = { type: "content-read" };
  }
  return validateActivity(ctx, payload);
}

// This isolated replay retains the actual failed final's Q3 leak and negative explanation instruction.
it("failed metaphysics encoding question reports the real leak instead of a negated explanation", async () => {
  const result = await candidate("写出戊的序数、阴阳、五行，格式如：5,阳,土。不写多余解释。", ["5,阳,土"]);
  expect(result).toMatchObject({ ok: false, issues: expect.arrayContaining(["answer format example reveals accepted answer"]) });
  if (!result.ok) expect(result.issues).not.toContain("accepted answer is empty or a bare keyword for explanation");
});

it.each([
  ["写出属性。格式示例：阳。", ["阳"]],
  ["Write the class. Format example: wood.", ["wood"]],
  ["输入分类，输入示例：“火”。", ["火"]],
  ["写出属性，格式如：阳土。", ["阳土"]],
  ["写出编码，格式如：`5,阳,土`。", ["5,阳,土"]],
  ["写出编码，格式如：5,阳,土。", ["5,阳,土"]],
])("rejects exact fixed-token format examples: %s", async (prompt, values) => {
  expect(await candidate(prompt, values)).toMatchObject({ ok: false, issues: expect.arrayContaining(["answer format example reveals accepted answer"]) });
});

it.each([
  "写出戊的编码，格式如：序数,阴阳,五行。不写多余解释。",
  "只写戊的阴阳，不要解释。",
  "填写戊的属性，无需说明理由。",
  "Give the class, no explanation needed.",
  "Give the class; do not explain.",
])("allows objective classification with negative explanation instructions: %s", async prompt => {
  expect((await candidate(prompt, ["阳"])).ok).toBe(true);
});

it.each([
  "请解释戊的属性，不写多余解释。",
  "说明为什么戊属阳土，无需说明格式。",
  "Explain why this is wood; do not explain formatting.",
  "为什么戊属阳土？",
  "请推导这一关系。",
])("still rejects a bare keyword for positive explanation requests: %s", async prompt => {
  expect(await candidate(prompt, ["阳"])).toMatchObject({ ok: false, issues: expect.arrayContaining(["accepted answer is empty or a bare keyword for explanation"]) });
});

it("does not confuse a longer format example or placeholder with an accepted prefix", async () => {
  expect((await candidate("填写类别，格式如：阳土。", ["阳"])).ok).toBe(true);
  expect((await candidate("填写编码，格式如：序数,阴阳,五行。", ["5,阳,土"])).ok).toBe(true);
});

it("frozen explicit per-step structure-table requirement rejects absent table and accepts actual table", async () => {
  const interactionRules = ["每步以虚构故事或实际问题引入，包含结构关系表、逐步例子、小实验、独立检查点、小结和理性边界。"];
  expect(await candidate("写出分类", ["类别X"], { interactionRules })).toMatchObject({ ok: false, issues: expect.arrayContaining(["frozen interaction rule requires a structure table"]) });
  expect((await candidate("写出分类", ["类别X"], { interactionRules, table: true })).ok).toBe(true);
});

it.each([[], ["结构关系表可作为补充材料。"], ["每步先阅读，无需包含结构关系表。"]])("unrelated or optional rules do not require a table: %j", async (...interactionRules) => {
  expect((await candidate("写出分类", ["类别X"], { interactionRules: interactionRules.flat() })).ok).toBe(true);
});

it("ordinary read-only content without a frozen table obligation remains valid", async () => {
  expect((await candidate("unused", [], { interactionRules: [], readOnly: true })).ok).toBe(true);
});

it.each([
  "每步包含结构关系表或图示",
  "每步包含结构关系表或者图示",
  "每步以问题引入，包含结构关系表或使用图示。",
])("an explicitly permitted diagram alternative does not force a table: %s", async rule => {
  expect((await candidate("unused", [], { interactionRules: [rule], readOnly: true })).ok).toBe(true);
});
