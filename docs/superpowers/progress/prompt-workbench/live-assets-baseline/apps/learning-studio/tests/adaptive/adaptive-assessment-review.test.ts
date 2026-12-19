import { expect, it } from "vitest";
import { AIAdaptiveGenerator } from "../../src/modules/adaptive/ai-adaptive-generator.js";
import type { ActivityContext, AdaptiveRawCaptureMetadata } from "../../src/modules/adaptive/adaptive-generator.js";
import type { AIGatewayRequest } from "../../src/modules/ai/ai-gateway.js";
import { harness, activity } from "./adaptive-fixtures.js";

async function fixture(symbolic = true, goal = "在新符号组合中分类并编码") {
  const h = await harness();
  h.context.learningDesign.courseMode = symbolic ? "traditional-symbolic-learning" : "quantitative";
  const slot = { slotId: "slot-0", order: 0, title: "Classify", goal, requiredCoverage: [goal], requiredSections: [], dependsOn: [] };
  const ctx: ActivityContext = { ...h.context, runId: h.run.runId, slot, plan: { planId: "plan-" + "1".repeat(16), identity: h.context.identity, slots: [slot], requiredCoverage: [goal], inputHash: "1".repeat(64), generatedAt: "2026-10-09T00:00:00.000Z" }, history: [], evidence: [], evidenceState: "unknown", remainingLoadBudget: {} };
  const edited: Record<string, any> = activity(ctx);
  edited.questions = ["q1", "q2"].map(id => ({ id, type: "short-answer", prompt: "按给定规则分类", accepted: { normalize: "trim", values: ["类别"] }, aiEnhanceFeedback: false, feedback: { correct: "依据分类规则", incorrect: "回看条件" }, knowledgePointIds: [], reviewable: true }));
  edited.activity.questionBindings = edited.questions.map((q: any, order: number) => ({ bindingId: "b" + order, questionId: q.id, required: true, placement: "activity-end", order }));
  edited.activity.completionRule = { type: "required-questions-correct" };
  return { ctx, edited };
}

function pipeline(outputs: Array<unknown | Error>, onCall?: (call: number) => void) {
  const requests: AIGatewayRequest[] = [];
  const captures: Array<{ raw: string; metadata?: AdaptiveRawCaptureMetadata }> = [];
  const normalizations: unknown[] = [];
  const generator = new AIAdaptiveGenerator({ complete: async request => {
    requests.push(request);
    onCall?.(requests.length);
    const output = outputs[requests.length - 1];
    if (output instanceof Error) throw output;
    return typeof output === "string" ? output : JSON.stringify(output);
  } }, async (raw, metadata) => { captures.push({ raw, metadata }); }, async changes => { normalizations.push(changes); });
  return { generator, requests, captures, normalizations };
}

it("symbolic assessment uses draft/editor/final v2 and a compact frozen third request", async () => {
  const { ctx, edited } = await fixture();
  const final = structuredClone(edited);
  final.questions[1].prompt = "比较新组合的指定有向边，判断其关系";
  final.teachingSummary = "实际分类与关系检查摘要";
  const p = pipeline([edited, edited, final]);
  expect(await p.generator.generateActivity(ctx)).toEqual(final);
  expect(p.requests).toHaveLength(3);
  expect(p.captures.map(x => x.metadata?.phase)).toEqual(["draft", "editor", "final"]);
  expect(p.captures.every(x => x.metadata?.pipelineVersion === "adaptive-ai-assessment-v2")).toBe(true);
  const input = JSON.parse(p.requests[2]!.user);
  expect(input).toMatchObject({ goal: ctx.slot.goal, requiredCoverage: ctx.slot.requiredCoverage, resolvedQuestionFormats: expect.any(Array), evidenceState: "unknown", edited });
  expect(input).not.toHaveProperty("originalRequest");
  expect(input).not.toHaveProperty("history");
  expect(input).not.toHaveProperty("learningDesign");
  expect(p.requests[2]!.user.length).toBeLessThan(p.requests[1]!.user.length);
});

it.each([[false, "计算未来值"], [true, "阅读文化背景"]] as const)("ordinary or unrelated goals retain two calls (%s,%s)", async (symbolic, goal) => {
  const { ctx, edited } = await fixture(symbolic, goal);
  const p = pipeline([edited, edited]);
  expect(await p.generator.generateActivity(ctx)).toEqual(edited);
  expect(p.requests).toHaveLength(2);
  expect(p.captures.map(x => x.metadata?.phase)).toEqual(["draft", "final"]);
  expect(p.captures.every(x => x.metadata?.pipelineVersion === "adaptive-ai-editor-v1")).toBe(true);
});

it.each([true, false])("trigger and third target use original serialization despite await-time caller mutation (%s)", async initial => {
  const { ctx, edited } = await fixture(initial, initial ? "分类新组合" : "计算未来值");
  const p = pipeline([edited, edited, edited], call => {
    if (call === 1) {
      ctx.learningDesign.courseMode = initial ? "quantitative" : "traditional-symbolic-learning";
      ctx.slot.goal = initial ? "无关阅读" : "分类新组合";
      ctx.slot.requiredCoverage = ["被改动的目标"];
    }
  });
  await p.generator.generateActivity(ctx);
  expect(p.requests).toHaveLength(initial ? 3 : 2);
  if (initial) expect(JSON.parse(p.requests[2]!.user)).toMatchObject({ goal: "分类新组合", requiredCoverage: ["分类新组合"] });
});

it("coverage alone can trigger symbolic review and object key order is irrelevant", async () => {
  const { ctx, edited } = await fixture(true, "阅读背景");
  ctx.slot.requiredCoverage = ["解释符号关系"];
  const final = { teachingSummary: edited.teachingSummary, coveredGoals: edited.coveredGoals, questions: edited.questions, activity: Object.fromEntries(Object.entries(edited.activity).reverse()) };
  const p = pipeline([edited, edited, final]);
  expect(await p.generator.generateActivity(ctx)).toEqual(edited);
  expect(p.requests).toHaveLength(3);
});

const illegalFinals: Array<[string, (p: Record<string, any>) => void]> = [
  ["root extra field", p => { p.certificate = "passed"; }],
  ["body", p => { p.activity.contentBlocks[0].paragraphs = ["changed"]; }],
  ["binding", p => { p.activity.questionBindings[0].required = false; }],
  ["identity", p => { p.activity.id = "other"; }],
  ["coverage", p => { p.coveredGoals = ["changed"]; }],
  ["coverage order", p => { p.coveredGoals.reverse(); }],
  ["question ID", p => { p.questions[0].id = "other"; }],
  ["question order", p => { p.questions.reverse(); }],
  ["question count", p => { p.questions.pop(); }],
  ["missing questions", p => { delete p.questions; }],
  ["missing summary", p => { delete p.teachingSummary; }],
  ["missing activity", p => { delete p.activity; }],
  ["missing coverage", p => { delete p.coveredGoals; }],
  ["non-array questions", p => { p.questions = null; }],
  ["non-string summary", p => { p.teachingSummary = null; }],
];
it.each(illegalFinals)("final fails closed for changed %s", async (_name, mutate) => {
  const { ctx, edited } = await fixture();
  edited.coveredGoals = ["first", "second"];
  const final = structuredClone(edited); mutate(final);
  const p = pipeline([edited, edited, final]);
  await expect(p.generator.generateActivity(ctx)).rejects.toMatchObject({ reason: "INVALID_RESPONSE" });
  expect(p.normalizations).toEqual([]);
  expect(p.captures).toHaveLength(3);
});

it.each(["malformed", new Error("third transport failed")])("third failure never falls back to editor: %s", async failure => {
  const { ctx, edited } = await fixture();
  const p = pipeline([edited, edited, failure]);
  await expect(p.generator.generateActivity(ctx)).rejects.toThrow();
  expect(p.requests).toHaveLength(3);
});

it("editor remains raw; normalization happens only after conserved final", async () => {
  const { ctx, edited } = await fixture();
  delete edited.questions[0].aiEnhanceFeedback;
  const p = pipeline([edited, edited, edited]);
  const result = await p.generator.generateActivity(ctx);
  expect(p.requests).toHaveLength(3);
  expect(JSON.parse(p.requests[2]!.user).edited.questions[0]).not.toHaveProperty("aiEnhanceFeedback");
  expect(result.questions[0]).toHaveProperty("aiEnhanceFeedback", false);
  expect(p.normalizations).toEqual([[{ path: "questions[0].aiEnhanceFeedback", from: "missing", to: false }]]);
  expect(JSON.parse(p.captures[1]!.raw).questions[0]).not.toHaveProperty("aiEnhanceFeedback");
  expect(JSON.parse(p.captures[2]!.raw).questions[0]).not.toHaveProperty("aiEnhanceFeedback");
});

it.each(["missing ID", "null question", "nonobject question", "duplicate ID", "empty ID", "illegal ID", "too long ID"])("even matching malformed question identities fail before normalization: %s", async invalid => {
  const { ctx, edited } = await fixture();
  delete edited.questions[0].aiEnhanceFeedback;
  if (invalid === "missing ID") delete edited.questions[0].id;
  else if (invalid === "null question") edited.questions[0] = null;
  else if (invalid === "nonobject question") edited.questions[0] = "not a question";
  else if (invalid === "duplicate ID") edited.questions[1].id = edited.questions[0].id;
  else if (invalid === "empty ID") edited.questions[0].id = "";
  else if (invalid === "illegal ID") edited.questions[0].id = "bad/id";
  else edited.questions[0].id = "q".repeat(129);
  const p = pipeline([edited, edited, edited]);
  await expect(p.generator.generateActivity(ctx)).rejects.toMatchObject({ reason: "INVALID_RESPONSE" });
  expect(p.normalizations).toEqual([]);
});
