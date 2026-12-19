import { describe, expect, it, vi } from "vitest";
import {
  GROUNDING_PROMPT_TOTAL_MAX_CHARS,
  TRUNCATED_MARK,
  USER_REFERENCE_MAX_CHARS,
  formatGroundingForPrompt
} from "../../src/modules/syllabus/grounding.js";
import { AiLearningDesignGenerator } from "../../src/modules/syllabus/ai-learning-design-generator.js";
import type { LearningDesignContract } from "../../src/shared/syllabus-contracts.js";
import type { AIGateway } from "../../src/modules/ai/ai-gateway.js";

function makeContract(overrides: Partial<LearningDesignContract> = {}): LearningDesignContract {
  return {
    courseMode: "exam-prep",
    learnerLevel: "中级",
    competencyGoal: "能分析案例并解释判断依据",
    competencyVerbs: ["分析", "解释"],
    progression: [{ stage: "基础", purpose: "建立概念框架", expectedEvidence: ["能复述核心概念"] }],
    learningUnit: { label: "版本", rationale: "按主题聚合", expectedScope: "2-4 个主题" },
    assessment: { purpose: "验证能力达成", formats: ["single-choice"], relationshipPattern: "activity-end", feedbackMode: "rule" },
    contentPolicy: { requiredSections: ["案例题组"], optionalSections: [], excludedSections: ["代码块"], loadRules: [] },
      interactionPolicy: { pacing: "stepwise", attemptBeforeFeedback: true, progressionRule: "先完成当前活动再进入下一活动" },
      masteryPolicy: {
        completionEvidence: ["activity-completion"],
        masteryEvidence: ["closed-book-recall"],
        reviewTrigger: "incorrect-or-low-confidence",
        promotionRule: "completion-does-not-imply-mastery"
      },
    grounding: { userSources: [], authorityBoundary: "用户提供资料为准", freshnessRequirement: "无" },
    ...overrides
  };
}

function gatewayStub(respond: (request: { system: string; user: string }) => string = () => "{}"): AIGateway & {
  calls: Array<{ system: string; user: string }>;
} {
  const calls: Array<{ system: string; user: string }> = [];
  return {
    calls,
    complete: vi.fn(async (request: { system: string; user: string }) => {
      calls.push(request);
      return respond(request);
    })
  } as unknown as AIGateway & { calls: typeof calls };
}

describe("formatGroundingForPrompt（Task 2：参考资料边界）", () => {
  it("渲染显式分隔标记并执行总量上限：预算外来源被忽略", () => {
    const formatted = formatGroundingForPrompt([
      { label: "official-outline", content: "A".repeat(4_000) },
      { label: "notes", content: "B".repeat(4_000) },
      { label: "third", content: "C".repeat(4_000) },
      { label: "fourth", content: "D".repeat(4_000) },
      { label: "ignored", content: "E" }
    ]);

    expect(formatted.promptText).toContain("<<<USER_REFERENCE label=official-outline>>>");
    expect(formatted.promptText).toContain("<<<END_USER_REFERENCE>>>");
    // 硬上限：渲染总量（含标记与截断）不超过 12,000 字符
    expect(formatted.promptText.length).toBeLessThanOrEqual(GROUNDING_PROMPT_TOTAL_MAX_CHARS);
    expect(formatted.promptText).not.toContain("label=ignored");
    expect(formatted.sourceLabels).not.toContain("ignored");
    expect(formatted.sourceLabels.length).toBeGreaterThanOrEqual(1);
  });

  it("超长来源确定性截断并带 [truncated] 标记；label 换行被清除", () => {
    const formatted = formatGroundingForPrompt([
      { label: "bad\nlabel\r\nhere", content: "x".repeat(USER_REFERENCE_MAX_CHARS + 500) }
    ]);

    expect(formatted.sourceLabels).toEqual(["bad label here"]);
    expect(formatted.promptText).toContain("label=bad label here");
    expect(formatted.promptText).toContain("[truncated]");
    expect(formatted.promptText).not.toContain("x".repeat(USER_REFERENCE_MAX_CHARS + 1));
    // 单条内容段（去掉标记行）不超过每来源上限 + 截断标记
    const segment = formatted.promptText.split("<<<USER_REFERENCE label=bad label here>>>\n")[1] ?? "";
    const content = segment.split(`\n<<<END_USER_REFERENCE>>>`)[0] ?? "";
    expect(content.length).toBeLessThanOrEqual(USER_REFERENCE_MAX_CHARS + TRUNCATED_MARK.length + 1);
  });

  it("空参考资料 → 空 promptText 与空 sourceLabels", () => {
    expect(formatGroundingForPrompt([])).toEqual({ promptText: "", sourceLabels: [] });
  });
});

describe("AiLearningDesignGenerator（Task 2：第一阶段 Contract 适配器）", () => {
  it("成功路径：解析 Contract JSON；prompt 携带 brief、分隔的参考资料、现行 Contract 与反馈", async () => {
    const contract = makeContract();
    const gateway = gatewayStub(() => JSON.stringify(contract));
    const generator = new AiLearningDesignGenerator(gateway);

    const result = await generator.generate({
      userBrief: "系统复习一个认证考试",
      references: [{ label: "outline", content: "official topics" }],
      current: makeContract({ courseMode: "generic-course" }),
      feedback: "把负载改小"
    });

    expect(result).toEqual({ ...contract, grounding: { ...contract.grounding, userSources: ["outline"] } });
    expect(gateway.calls).toHaveLength(1);
    expect(gateway.calls[0]!.user).toContain("系统复习一个认证考试");
    expect(gateway.calls[0]!.user).toContain("<<<USER_REFERENCE label=outline>>>");
    expect(gateway.calls[0]!.user).toContain('"courseMode": "generic-course"');
    expect(gateway.calls[0]!.user).toContain("把负载改小");
    expect(gateway.calls[0]!.system).toContain("数据");
  });

  it("非法 JSON → AIGatewayError(INVALID_RESPONSE)；Schema 违例 → AIGatewayError(INVALID_RESPONSE)", async () => {
    const badJson = new AiLearningDesignGenerator({
      complete: async () => "这不是 JSON"
    } as unknown as AIGateway);
    await expect(badJson.generate({ userBrief: "x", references: [], current: null })).rejects.toMatchObject({
      reason: "INVALID_RESPONSE"
    });

    const badSchema = new AiLearningDesignGenerator({
      complete: async () => JSON.stringify({ courseMode: "exam-prep" })
    } as unknown as AIGateway);
    await expect(badSchema.generate({ userBrief: "x", references: [], current: null })).rejects.toMatchObject({
      reason: "INVALID_RESPONSE"
    });
  });

  it("provider 失败原样上抛（保持 REQUEST_FAILED 语义，服务层映射 AI_UNAVAILABLE）", async () => {
    const generator = new AiLearningDesignGenerator({
      complete: async () => {
        throw Object.assign(new Error("网络失败"), { name: "AIGatewayError", reason: "REQUEST_FAILED" });
      }
    } as unknown as AIGateway);
    await expect(generator.generate({ userBrief: "x", references: [], current: null })).rejects.toMatchObject({
      reason: "REQUEST_FAILED"
    });
  });
});
