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

it.each([true, false])('actual gateway stages carry approachable language without weakening frozen constraints (symbolic=%s)', async symbolic => {
  const { ctx, edited } = await fixture(symbolic, symbolic ? '分类新组合并解释关系' : '计算未来值');
  const p = pipeline(symbolic ? [edited, edited, edited] : [edited, edited]);
  expect(await p.generator.generateActivity(ctx)).toEqual(edited);
  for (const request of p.requests) {
    const policy = JSON.parse(request.user).teachingStylePolicy;
    expect(policy).toEqual(expect.any(String));
    for (const requirement of ['教学正文、题干、选项和反馈', '像老师面对面讲解', '生活情境参与推理', '短句直问', '第一次出现的术语', '不硬套故事', '不删必要时点', '风险与可兑现条件', '计息口径', '精度', '不能泄露答案', '不改变题型、评分规则或冻结coverage', 'teachingNorms.languageStyle', '课程语言与专业受众', '不覆盖已批准的语言、水平与教学风格']) {
      expect(policy).toContain(requirement);
      expect(request.system).toContain(requirement);
    }
  }
  expect(p.requests[0]!.system).toContain('coveredGoals must copy slot.requiredCoverage verbatim');
  expect(p.requests[1]!.system).toContain('同风险且可兑现');
  expect(p.requests[1]!.system).toContain('不提前给新检查点的完整推导或最终答案');
  expect(JSON.parse(p.requests[0]!.user).slot.requiredCoverage).toEqual(ctx.slot.requiredCoverage);
  if (symbolic) {
    expect(p.requests[2]!.system).toContain('activity全部正文、绑定、完成规则及身份必须原样保留');
    expect(p.requests[2]!.system).toContain('此阶段的语言润色仅作用于允许修改的questions及其feedback');
    expect(p.requests[2]!.system).toContain('不能为润色修改正文');
  }
});

it('draft and final editor enforce actual ID, reasoning, feedback and unknown-evidence safeguards after failed real sampling', async () => {
  const { ctx, edited } = await fixture(false, '计算未来值');
  const p = pipeline([edited, edited]);
  await p.generator.generateActivity(ctx);
  for (const request of p.requests) {
    expect(request.system).toContain('说清人物为什么需要这次计算或判断');
    expect(request.system).toContain('不能把固定的未来目标金额说成变少');
    for (const requirement of ['knowledgePointIds中的每个ID', '^[A-Za-z0-9][A-Za-z0-9._:-]*$', '不逐项点名排除', 'evidenceState为unknown时', '未知而非已掌握', '不能只写在purpose或teachingSummary']) expect(request.system).toContain(requirement);
  }
  const draft = JSON.parse(p.requests[0]!.user);
  const checklist = JSON.parse(p.requests[1]!.user).finalOutputChecklist;
  expect(checklist).toEqual(expect.any(String));
  expect(draft.outputRequirements.rules).toContain(checklist);
  expect(checklist).toContain('题内所比较的时点、固定量与变化量');
  expect(checklist).toContain('不构成投资建议');
  expect(p.requests[1]!.system).toContain(checklist);
  expect(draft.outputRequirements.idPrefix).toBe(ctx.slot.slotId + '-');
  expect(draft.outputRequirements.fixedEnvelope.coveredGoals).toEqual(ctx.slot.requiredCoverage);
});

it.each([true, false])('retry feedback directs cause questions to a review location without giving their answer (symbolic=%s)', async symbolic => {
  const { ctx, edited } = await fixture(symbolic, symbolic ? '分类并解释关系' : '比较现值与未来值');
  const p = pipeline(symbolic ? [edited, edited, edited] : [edited, edited]);
  await p.generator.generateActivity(ctx);
  for (const request of p.requests) {
    expect(request.system).toContain('原因解释single-choice的错误反馈');
    expect(request.system).toContain('只能指向回看位置或检验方向');
    expect(request.system).toContain('不陈述本题的正确因果链');
    expect(request.system).toContain('数值题的错误提示不报最终结果');
    expect(request.system).not.toContain('错误反馈指明应回看的条件/规则/机制但不泄露答案');
  }
  expect(p.requests[0]!.system).not.toContain('incorrect feedback names the reasoning to revisit');
  expect(p.requests[0]!.system).toContain('For explanation-choice questions, incorrect feedback only points to where to reread or what to check');
  expect(p.requests[0]!.system).toContain('never states the correct causal chain or eliminates alternatives');
  expect(p.requests[0]!.system).toContain('numerical incorrect feedback never gives the final result');
  for (const request of p.requests.slice(0, 2)) {
    expect(request.system).toContain('实际type=table的参数表');
    expect(request.system).toContain('符号、含义、本例值、单位');
    expect(request.system).toContain('不能用利率实验对照表替代参数表');
    expect(request.system).toContain('正金额、正利率和实际期数');
    expect(request.system).toContain('将必要条件写进这道题');
  }
});

it('actual local draft failure reaches the teaching editor and is repaired within the original two calls', async () => {
  const { ctx, edited } = await fixture(false, '计算未来值');
  const draft = structuredClone(edited);
  delete draft.activity.completionRule;
  const p = pipeline([draft, edited]);
  expect(await p.generator.generateActivity(ctx)).toEqual(edited);
  expect(p.requests).toHaveLength(2);
  const input = JSON.parse(p.requests[1]!.user);
  expect(input.draft).toEqual(draft);
  expect(input.draftDiagnostics).toMatchObject({ scope: 'local-structure-only', semantic: 'not-run', publishedSnapshotsChecked: 0, ok: false, errorCode: 'SCHEMA_FAILED', issues: expect.arrayContaining([expect.any(String)]) });
  expect(input.draftDiagnostics).not.toHaveProperty('value');
  expect(input.draftDiagnostics).not.toHaveProperty('checkedAt');
  expect(p.requests[1]!.system).toContain('局部结构通过不等于算术、语义或教学风格达标');
});

it('teaching editing targets actual frozen competence and life decisions even after a locally valid draft', async () => {
  const { ctx, edited } = await fixture(false, '比较今天的预算与一期未来目标');
  ctx.learningDesign.assessment.formats = ['short-answer'];
  const p = pipeline([edited, edited]);
  await p.generator.generateActivity(ctx);
  expect(p.requests).toHaveLength(2);
  expect(JSON.parse(p.requests[1]!.user).draftDiagnostics.issues ?? []).toEqual([]);
  expect(JSON.parse(p.requests[1]!.user).draftDiagnostics).toMatchObject({ scope: 'local-structure-only', semantic: 'not-run', publishedSnapshotsChecked: 0, ok: true });
  for (const requirement of ['先在内部逐条检查实际正文与每道题', '必要时实质改写', '生活用途和选择后果', '不能用定义或性质识别替代原因判断', '冻结输入与已发布history不可改，不代表未发布draft句子不可改']) expect(p.requests[1]!.system).toContain(requirement);
  expect(p.requests[1]!.system).not.toContain('只为实际错误或缺项修改对应部分，不为显示编辑');
});

it('draft diagnostics and the editor context use the original serialization despite caller mutation', async () => {
  const { ctx, edited } = await fixture(false, '一期计算');
  ctx.learningDesign.assessment.formats = ['short-answer'];
  const p = pipeline([edited, edited], call => {
    if (call !== 1) return;
    ctx.slot.requiredCoverage = ['changed coverage'];
    ctx.teachingNorms.interactionRules = ['每步包含结构关系表'];
    ctx.learningDesign.contentPolicy.excludedSections = ['Read'];
    ctx.learningDesign.assessment.formats = [];
  });
  await p.generator.generateActivity(ctx);
  const frozen = JSON.parse(p.requests[0]!.user);
  const editor = JSON.parse(p.requests[1]!.user);
  expect(editor.context).toEqual(frozen);
  expect(editor.originalRequest).toEqual(p.requests[0]);
  expect(editor.draftDiagnostics).toMatchObject({ scope: 'local-structure-only', semantic: 'not-run', ok: true });
  expect(p.requests).toHaveLength(2);
});
