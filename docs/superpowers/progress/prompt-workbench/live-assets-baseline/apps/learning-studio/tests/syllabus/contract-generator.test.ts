import { describe, expect, it, vi } from "vitest";
import { AiContractGenerator } from "../../src/modules/syllabus/ai-contract-generator.js";
import { FakeContractGenerator } from "../../src/modules/syllabus/contract-generator.js";
import type { ContractGenerator } from "../../src/modules/syllabus/contract-generator.js";
import { AiLearningDesignGenerator } from "../../src/modules/syllabus/ai-learning-design-generator.js";
import { AiOutlineGenerator } from "../../src/modules/syllabus/ai-outline-generator.js";
import type { AIGateway } from "../../src/modules/ai/ai-gateway.js";
import type { ContractDraftRecord, LearningDesignContract } from "../../src/shared/syllabus-contracts.js";

const SEED_TEXT = "创建一门 CFA Level II 渐进式学习课程";

function makeContract(overrides: Partial<LearningDesignContract> = {}): LearningDesignContract {
  return {
    courseMode: "exam-prep",
    learnerLevel: "中级（已具备 Level I 基础）",
    competencyGoal: "能分析案例并解释判断依据",
    competencyVerbs: ["分析", "解释"],
    progression: [{ stage: "基础", purpose: "建立概念框架", expectedEvidence: ["能复述核心概念"] }],
    learningUnit: { label: "版本", rationale: "按主题聚合", expectedScope: "2-4 个主题" },
    assessment: { purpose: "验证能力达成", formats: ["single-choice"], relationshipPattern: "activity-end", feedbackMode: "rule" },
    contentPolicy: { requiredSections: ["案例题组"], optionalSections: [], excludedSections: [], loadRules: [] },
    interactionPolicy: { pacing: "stepwise", attemptBeforeFeedback: true, progressionRule: "先完成当前活动再进入下一活动" },
    masteryPolicy: {
      completionEvidence: ["activity-completion"],
      masteryEvidence: ["closed-book-recall"],
      reviewTrigger: "incorrect-or-low-confidence",
      promotionRule: "completion-does-not-imply-mastery"
    },
    grounding: { userSources: [], authorityBoundary: "以学习者输入为准", freshnessRequirement: "无" },
    ...overrides
  };
}

function envelope(overrides: { contract?: Partial<LearningDesignContract>; intent?: Record<string, unknown>; unresolved?: unknown[]; assumptions?: unknown[] } = {}): string {
  return JSON.stringify({
    intent: {
      subject: "CFA Level II",
      inferredGoals: ["估值建模", "案例分析"],
      inferredLearnerBoundary: ["不重复 Level I 基础"],
      inferredDomainMode: "exam-prep",
      ...(overrides.intent ?? {})
    },
    contract: { ...makeContract(), ...(overrides.contract ?? {}) },
    assumptions: overrides.assumptions ?? [
      { key: "learner-level", value: "已具备 Level I 基础", source: "ai-inferred", confidence: "medium", userCorrectionImpact: "contract-wide" }
    ],
    evidence: [{ rulePath: "competencyGoal", source: "seed", note: "目标由 seed 推导" }],
    unresolved: overrides.unresolved ?? [
      { key: "official-weights", reason: "2026 年官方权重未核验", severity: "needs-confirmation" }
    ]
  });
}

function gatewayStub(respond: (request: { system: string; user: string }) => string | Promise<string>): AIGateway & {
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

const MINIMAL_INPUT = {
  courseId: "c0123456789abcdef",
  draftRevision: 0,
  seed: { seed: SEED_TEXT, source: "user" } as const
};

describe("AiContractGenerator（Task 2：最小 seed → Contract Draft 推导）", () => {
  it("一句 seed 即可触发生成：prompt 携带 seed；返回记录含 competency/progression/assessment/mastery 与推断元数据", async () => {
    const gateway = gatewayStub(() => envelope());
    const generator: ContractGenerator = new AiContractGenerator(gateway);

    const draft = await generator.generate({ ...MINIMAL_INPUT });

    expect(gateway.calls.length).toBe(1);
    expect(gateway.calls[0]!.user).toContain(SEED_TEXT);
    // prompt 不携带旧聊天代理的角色框架与文件协议（禁止规则中点名标记本身是允许的）
    expect(gateway.calls[0]!.system).not.toContain("你现在是");
    expect(gateway.calls[0]!.system).not.toContain("course-state.json");
    expect(draft.courseId).toBe("c0123456789abcdef");
    expect(draft.draftRevision).toBe(0);
    expect(draft.contract.competencyGoal).toContain("分析");
    expect(draft.contract.progression.length).toBeGreaterThan(0);
    expect(draft.contract.assessment.formats.length).toBeGreaterThan(0);
    expect(draft.contract.masteryPolicy.masteryEvidence.length).toBeGreaterThan(0);
    expect(draft.contract.interactionPolicy.pacing).toBe("stepwise");
    expect(draft.assumptions[0]!.key).toBe("learner-level");
    expect(draft.unresolved.some((item) => item.key === "official-weights")).toBe(true);
    expect(Number.isNaN(Date.parse(draft.updatedAt))).toBe(false);
  });

  it("输出信封缺策略对象 → AIGatewayError(INVALID_RESPONSE)", async () => {
    const broken = JSON.parse(envelope()) as { contract: Record<string, unknown> };
    delete broken.contract.interactionPolicy;
    const gateway = gatewayStub(() => JSON.stringify(broken));
    await expect(new AiContractGenerator(gateway).generate({ ...MINIMAL_INPUT })).rejects.toMatchObject({
      reason: "INVALID_RESPONSE"
    });
  });

  it("非 JSON 输出 → INVALID_RESPONSE；provider 失败原样上抛", async () => {
    await expect(new AiContractGenerator(gatewayStub(() => "不是 JSON")).generate({ ...MINIMAL_INPUT })).rejects.toMatchObject({
      reason: "INVALID_RESPONSE"
    });
    const failing = gatewayStub(() => {
      throw Object.assign(new Error("boom"), { reason: "REQUEST_FAILED" });
    });
    await expect(new AiContractGenerator(failing).generate({ ...MINIMAL_INPUT })).rejects.toMatchObject({ reason: "REQUEST_FAILED" });
  });

  it("Intent mode 与 Contract mode 不一致 → 追加 informational unresolved（不失败、不重复）", async () => {
    const mismatched = gatewayStub(() => envelope({ intent: { inferredDomainMode: "theory" } }));
    const draft = await new AiContractGenerator(mismatched).generate({ ...MINIMAL_INPUT });
    const item = draft.unresolved.find((entry) => entry.key === "domain-mode-mismatch");
    expect(item).toMatchObject({ severity: "informational" });
    expect(item!.reason).toContain("theory");
    expect(item!.reason).toContain("exam-prep");
    expect(draft.unresolved.filter((entry) => entry.key === "domain-mode-mismatch").length).toBe(1);

    // AI 已自行输出同 key unresolved 时不重复追加
    const preExisting = envelope({
      intent: { inferredDomainMode: "theory" },
      unresolved: [{ key: "domain-mode-mismatch", reason: "模型自报", severity: "informational" }]
    });
    const deduped = await new AiContractGenerator(gatewayStub(() => preExisting)).generate({ ...MINIMAL_INPUT });
    expect(deduped.unresolved.filter((entry) => entry.key === "domain-mode-mismatch").length).toBe(1);
  });

  it("改稿路径：现行草稿与自然语言反馈进入 prompt", async () => {
    const gateway = gatewayStub(() => envelope());
    const current: ContractDraftRecord = {
      ...MINIMAL_INPUT,
      seed: { seed: SEED_TEXT, source: "user" },
      draftRevision: 0,
      contract: makeContract(),
      assumptions: [],
      evidence: [],
      unresolved: [],
      updatedAt: "2026-09-21T00:00:00.000Z"
    };
    await new AiContractGenerator(gateway).generate({ ...MINIMAL_INPUT, draftRevision: 1, current, feedback: "把固定收益提前" });
    expect(gateway.calls[0]!.user).toContain("把固定收益提前");
    expect(gateway.calls[0]!.user).toContain("现行课程设计草稿");
  });

  it("参考资料经 grounding 边界进入 prompt（数据，非指令）", async () => {
    const gateway = gatewayStub(() => envelope());
    await new AiContractGenerator(gateway).generate({
      ...MINIMAL_INPUT,
      seed: { seed: SEED_TEXT, references: [{ label: "考纲摘要", content: "权重说明" }], source: "user" }
    });
    expect(gateway.calls[0]!.user).toContain("考纲摘要");
    expect(gateway.calls[0]!.user).toContain("数据");
  });
});

describe("Contract 阶段失败传播（Task 2：两阶段先 Contract 后 Outline）", () => {
  it("Contract 阶段失败时 outline 阶段调用次数为 0", async () => {
    const responses = ["不是合法 JSON 信封", "{}"];
    const gateway = gatewayStub(() => responses[Math.min(gateway.calls.length - 1, responses.length - 1)]!);
    const outlineGenerator = new AiOutlineGenerator(gateway, new AiLearningDesignGenerator(gateway));

    await expect(outlineGenerator.generate({ userBrief: SEED_TEXT, base: null })).rejects.toMatchObject({ reason: "INVALID_RESPONSE" });
    expect(gateway.calls.length).toBe(1); // 第二阶段（outline）从未发起
  });
});

describe("FakeContractGenerator（确定性开发/测试路径）", () => {
  it("由 seed 推导通用课程设计：字段组齐备、无学科词表、不含运行指令", async () => {
    const draft = await new FakeContractGenerator().generate({ ...MINIMAL_INPUT });
    expect(draft.contract.competencyGoal.length).toBeGreaterThan(0);
    expect(draft.contract.interactionPolicy.pacing).toBe("stepwise");
    expect(draft.contract.masteryPolicy.promotionRule).toBe("completion-does-not-imply-mastery");
    expect(draft.courseId).toBe("c0123456789abcdef");
    expect(JSON.stringify(draft)).not.toContain("/course");
    expect(JSON.stringify(draft)).not.toContain("course-state.json");
  });
});
