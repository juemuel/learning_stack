import { expect, it } from "vitest";
import { harness, activity } from "./adaptive-fixtures.js";
import { FakeAdaptiveGenerator, type ActivityContext } from "../../src/modules/adaptive/adaptive-generator.js";
import { buildActivityRequest, buildActivityEditorRequest } from "../../src/modules/adaptive/ai-adaptive-generator.js";

async function lesson(symbolic: boolean): Promise<ActivityContext> {
  const h = await harness();
  const base = structuredClone(h.context);
  if (symbolic) {
    base.blueprint.learningGoal = "按阴阳和五行分类十天干，用关系表说明相邻符号的异同";
    base.blueprint.scope = "十天干符号分类；虚构场景中的符号对照";
    base.learningDesign.progression = [{ stage: "符号分类", purpose: "先分类再对照关系，改变符号观察分类变化", expectedEvidence: ["在未解答的新符号组合中独立分类并解释关系"] }];
    base.learningDesign.assessment.formats = ["single-choice", "short-answer"];
  } else {
    base.blueprint.learningGoal = "在同风险且可兑现条件下计算PV与FV并解释复利指数";
    base.blueprint.scope = "货币时间价值、正反向换算、两期复利与参数变化实验";
    base.learningDesign.progression = [{ stage: "货币时间价值", purpose: "用完整数值代入计算PV与FV，再改变利率观察逐期变化", expectedEvidence: ["在新参数情境独立计算FV并解释指数"] }];
  }
  base.learningDesign.competencyGoal = base.blueprint.learningGoal;
  const planned = await new FakeAdaptiveGenerator().plan(base);
  const slot = planned.slots[0]!;
  return { ...base, runId: h.run.runId, slot, plan: { ...planned, planId: "plan-" + "1".repeat(16), identity: base.identity, inputHash: "1".repeat(64), generatedAt: "2026-10-09T00:00:00.000Z" }, history: [], evidence: [], evidenceState: "unknown", remainingLoadBudget: {} };
}

// Removing either side of the domain-neutral decision would force arithmetic into conceptual lessons.
it.each([true, false])("draft and editor carry goal-driven numeric and conceptual teaching contracts (symbolic=%s)", async symbolic => {
  const ctx = await lesson(symbolic);
  const request = buildActivityRequest(ctx);
  const input = JSON.parse(request.user);
  const editor = buildActivityEditorRequest(ctx, activity(ctx), request);
  expect(request.system).toContain("Only when the current goal or actual evidence involves arithmetic");
  expect(request.system).toContain("For conceptual or symbolic goals");
  expect(request.system).toContain("only for an actual numerical error");
  expect(request.system).toContain("for conceptual errors contrast the relevant rules and relationships");
  expect(request.system).toContain("relationship/structure table");
  expect(request.system).toContain("changing a symbol, order or scenario");
  expect(request.system).toContain("Do not invent financial formulas, units or personal predictions");
  const rules = input.outputRequirements.rules.join("\n");
  expect(rules).toContain("仅当当前目标或实际证据涉及数值计算");
  expect(rules).toContain("概念或符号目标");
  expect(rules).toContain("关系/结构表");
  expect(rules).toContain("完整分类或编码例子");
  expect(rules).toContain("改变符号、顺序或情境");
  expect(editor.system).toContain("数值目标或实际数值证据");
  expect(editor.system).toContain("概念或符号目标");
  expect(editor.system).toContain("分类或编码");
  expect(editor.system).toContain("仅实际数值错误要求正确计算对照");
  expect(editor.system).toContain("概念错误用规则与关系对照");
  expect(JSON.parse(editor.user).originalRequest).toEqual(request);
  expect(JSON.parse(editor.user).context).toEqual(input);
  expect(input.slot).toEqual(ctx.slot);
  expect(input.learningDesign).toEqual(ctx.learningDesign);
  expect(input.evidenceState).toBe("unknown");
  expect(input.resolvedQuestionFormats).toContain("single-choice");
  expect(request.system).toContain("Unknown evidence means unknown mastery");
  expect(request.system).toContain("coveredGoals must copy slot.requiredCoverage verbatim");
  expect(request.system).toContain("All 16 block types and 5 question types");
  expect(editor.system).toContain("不提前给新检查点的完整推导或最终答案");
});

it("quantitative requests retain substitution, exponent, expression and independent-result safeguards", async () => {
  const ctx = await lesson(false);
  const request = buildActivityRequest(ctx);
  const rules = JSON.parse(request.user).outputRequirements.rules.join("\n");
  for (const requirement of ["完整数值代入与中间结果", "百分比转小数", "同风险且可兑现", "括号外乘数必须作用于全部项", "指数表示连续乘", "不得使用已完整解答示例的同一组数值", "不能被另一结果量计算或方法识别替代", "只输入数字，不写单位或千分位"]) expect(rules).toContain(requirement);
  const editor = buildActivityEditorRequest(ctx, activity(ctx), request);
  for (const requirement of ["独立展开括号并应用分配律", "不能丢失常数项的乘数", "参数和指数期数来自题干", "未被正文解答的新案例计算题", "保持不变的首期输入不可声称增大"]) expect(editor.system).toContain(requirement);
});



it("draft and editor explicitly repair the actual symbolic story, reuse and strength errors", async () => {
  const ctx = await lesson(true);
  ctx.previousSummaries = [];
  ctx.learningDesign.grounding.userSources.push("旧总结背景（来源已标注）：关系不等于力量；非当前作答。");
  const request = buildActivityRequest(ctx);
  const editor = buildActivityEditorRequest(ctx, activity(ctx), request);
  const rules = JSON.parse(request.user).outputRequirements.rules.join("\n");
  for (const text of [rules, editor.system]) {
    for (const requirement of [
      "虚构人物、具体任务和待解决的编码或关系问题",
      "旧总结是有来源的历史背景，不是当前作答或掌握证据",
      "grounding.userSources中明确标注的旧总结背景",
      "未解答的新符号组合及自足情境",
      "不能只查表抄出标签",
      "操作—观察—对照",
      "不能仅凭阴阳、类别或象征类比推出力量强弱",
      "所有短答格式仅用文字或占位说明",
    ]) expect(text).toContain(requirement);
  }
  expect(JSON.parse(request.user).previousSummaries).toEqual([]);
  expect(JSON.parse(request.user).learningDesign.grounding.userSources).toEqual(ctx.learningDesign.grounding.userSources);
  expect(JSON.parse(request.user).evidenceState).toBe("unknown");
});

it("relationship question requests constrain directed edges before validating alternatives", async () => {
  const ctx = await lesson(true);
  const request = buildActivityRequest(ctx);
  const editor = buildActivityEditorRequest(ctx, activity(ctx), request);
  const rules = JSON.parse(request.user).outputRequirements.rules.join("\n");
  for (const text of [rules, editor.system]) {
    expect(text).toContain("每道关系题必须明确比较对象与方向，或限定按给定顺序逐对比较的相邻边");
    expect(text).toContain("独立枚举题内全部待比较关系边");
    expect(text).toContain("不同配对可能具有不同关系时，不能笼统询问整组的唯一关系");
    expect(text).toContain("逐个核验全部选项在指定对象、方向及每条边上的真假");
  }
  expect(JSON.parse(editor.user).context).toEqual(JSON.parse(request.user));
});

it("editor ends with critical symbolic repair priorities even when draft omitted structure and transfer", async () => {
  const ctx = await lesson(true);
  const request = buildActivityRequest(ctx);
  const draft = activity(ctx);
  draft.activity.contentBlocks = [{ type: "prose", blockId: "only-prose", paragraphs: ["已讲授全部分类口诀"] }];
  const editor = buildActivityEditorRequest(ctx, draft, request);
  const input = JSON.parse(editor.user);
  expect(Object.keys(input).at(-1)).toBe("repairPriorities");
  expect(input.draft).toEqual(draft);
  expect(input.context).toEqual(JSON.parse(request.user));
  for (const text of [JSON.parse(request.user).outputRequirements.rules.join("\n"), input.repairPriorities.join("\n")]) {
    expect(text).toContain("实际table块");
    expect(text).toContain("两个独立属性及对应分类规则");
    expect(text).toContain("具体编码用途与待解决问题");
    expect(text).toContain("未演示的新混合符号组合");
    expect(text).toContain("同时应用两个分类维度");
    expect(text).toContain("不能以正文整组口诀的原串识别替代独立迁移");
  }
});

it("closing repair priorities enforce boundaries, unhinted relationships and exact JSON closure", async () => {
  const ctx = await lesson(true);
  const request = buildActivityRequest(ctx);
  const editor = buildActivityEditorRequest(ctx, activity(ctx), request);
  for (const text of [JSON.parse(request.user).outputRequirements.rules.join("\n"), JSON.parse(editor.user).repairPriorities.join("\n")]) {
    expect(text).toContain("冻结的专业与安全边界须在实际正文或适用的小结中明确落实");
    expect(text).toContain("符号约定不等于现实因果或命运预测");
    expect(text).toContain("不能据此作重大专业决策");
    expect(text).toContain("关系检查题不能用只指向唯一正确关系类型的前缀提示答案");
    expect(text).toContain("只限定比较对象与方向或待比较边");
    expect(text).toContain("最终根对象严格仅含activity、questions、coveredGoals、teachingSummary四个字段");
    expect(text).toContain("检查完整JSON闭合，不多写外层对象或额外结束大括号");
  }
});
