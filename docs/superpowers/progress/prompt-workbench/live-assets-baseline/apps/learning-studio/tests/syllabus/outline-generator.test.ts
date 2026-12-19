import { describe, expect, it, vi } from "vitest";
import { AiOutlineGenerator } from "../../src/modules/syllabus/ai-outline-generator.js";
import { FakeOutlineGenerator } from "../../src/modules/syllabus/outline-generator.js";
import { createOutlineGeneratorFromEnv } from "../../src/modules/syllabus/outline-provider.js";
import { outlineDraftSchema } from "../../src/modules/syllabus/syllabus-schema.js";
import { AIGatewayError, type AIGateway } from "../../src/modules/ai/ai-gateway.js";
import type { LearningDesignContract } from "../../src/shared/syllabus-contracts.js";

const VALID_DRAFT = {
  title: "日语五十音入门",
  description: "面向零基础的日语入门大纲。",
  teachingNorms: {
    languageStyle: "简体中文讲解",
    perInteractionLoad: { maxNewVocabulary: 10, maxGrammarPoints: 2 },
    interactionRules: ["先讲概念再练习"],
    requiredContentSections: ["讲解", "练习"]
  },
  versionBlueprints: [
    {
      id: "v1",
      title: "平假名基础",
      introduction: "认识平假名。",
      learningGoal: "能读假名。",
      scope: "清音。",
      estimatedStudyTime: "约 2 课时",
      boundaries: { professional: [], safety: [], copyright: [] }
    },
    {
      id: "v2",
      title: "自我介绍",
      introduction: "开口说日语。",
      learningGoal: "完成自我介绍。",
      scope: "问候语。",
      estimatedStudyTime: "约 1 课时",
      boundaries: { professional: [], safety: [], copyright: [] }
    }
  ]
};

const CONTRACT: LearningDesignContract = {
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
  grounding: { userSources: [], authorityBoundary: "以学习者提供的资料为准", freshnessRequirement: "无" }
};

/** 两阶段队列网关：按调用次序返回预置响应并记录请求。 */
function queueGateway(responses: string[]): AIGateway & { calls: Array<{ system: string; user: string }> } {
  const calls: Array<{ system: string; user: string }> = [];
  return {
    calls,
    complete: vi.fn(async (request: { system: string; user: string }) => {
      calls.push(request);
      const next = responses[calls.length - 1] ?? "{}";
      return next;
    })
  } as unknown as AIGateway & { calls: typeof calls };
}

/** 第二阶段大纲响应夹具：teachingNorms 为规范形态（内嵌契约）。 */
const OUTLINE_STAGE_TWO = {
  ...VALID_DRAFT,
  teachingNorms: {
    languageStyle: "简体中文讲解",
    learningDesign: CONTRACT,
    interactionRules: ["先讲概念再练习"],
    requiredContentSections: ["案例题组"]
  }
};

describe("FakeOutlineGenerator（仅测试/显式开发模式）", () => {
  const generator = new FakeOutlineGenerator();

  it("首次生成产出 Schema 合法、固定 v1..v3 的整份大纲", async () => {
    const draft = await generator.generate({ userBrief: "我想学日语五十音和自我介绍", base: null });
    expect(outlineDraftSchema.safeParse(draft).success).toBe(true);
    expect(draft.versionBlueprints.map((b) => b.id)).toEqual(["v1", "v2", "v3"]);
    expect(draft.title).toContain("日语");
    expect(draft.description).toContain("我想学日语五十音和自我介绍");
  });

  it("相同 brief 确定性（两次 deep equal）；不同 brief 大纲不同", async () => {
    const brief = "我想系统学习 CFA 一级";
    const a = await generator.generate({ userBrief: brief, base: null });
    const b = await generator.generate({ userBrief: brief, base: null });
    expect(a).toEqual(b);
    const other = await generator.generate({ userBrief: "我想学日语五十音", base: null });
    expect(other.title).not.toBe(a.title);
  });

  it("微调保留稳定 id 与 teachingNorms，反馈并入 description；空反馈退化为原大纲", async () => {
    const first = await generator.generate({ userBrief: "我想学日语五十音", base: null });
    const tuned = await generator.generate({ userBrief: "我想学日语五十音", base: first, feedback: "请多安排一些练习题" });
    expect(tuned.versionBlueprints.map((b) => b.id)).toEqual(["v1", "v2", "v3"]);
    expect(tuned.title).toBe(first.title);
    expect(tuned.teachingNorms).toEqual(first.teachingNorms);
    expect(tuned.description).toContain("请多安排一些练习题");
    expect(await generator.generate({ userBrief: "我想学日语五十音", base: first, feedback: "" })).toEqual(first);
  });
});

describe("AiOutlineGenerator（真实 provider 适配，两阶段）", () => {
  it("两阶段：同一网关先 Contract 后 Outline；契约与分隔参考资料进入第二段 prompt", async () => {
    const gateway = queueGateway([JSON.stringify(CONTRACT), JSON.stringify(OUTLINE_STAGE_TWO)]);
    const generator = new AiOutlineGenerator(gateway);
    const draft = await generator.generate({
      userBrief: "系统复习一个认证考试",
      references: [{ label: "outline", content: "official topics" }],
      base: null
    });

    expect(draft.teachingNorms.learningDesign.courseMode).toBe("exam-prep");
    expect(outlineDraftSchema.safeParse(draft).success).toBe(true);
    expect(gateway.calls).toHaveLength(2);
    expect(gateway.calls[0]!.user).toContain("系统复习一个认证考试");
    expect(gateway.calls[0]!.user).toContain("<<<USER_REFERENCE label=outline>>>");
    expect(gateway.calls[1]!.user).toContain('"courseMode": "exam-prep"');
    expect(gateway.calls[1]!.user).toContain("<<<USER_REFERENCE label=outline>>>");
    expect(gateway.calls[1]!.system).toContain("大纲");
    expect(gateway.calls[1]!.system).toContain("顶层必须包含 title");
  });

  it("Contract 阶段失败 → 直接失败，零大纲阶段调用（不回落 Fake）", async () => {
    const gateway = queueGateway(["这不是 JSON", JSON.stringify(OUTLINE_STAGE_TWO)]);
    await expect(new AiOutlineGenerator(gateway).generate({ userBrief: "学习一个主题", base: null })).rejects.toMatchObject({
      reason: "INVALID_RESPONSE"
    });
    expect(gateway.calls).toHaveLength(1);
  });

  it("首次生成：合法 JSON（含代码围栏）解析为 OutlineDraft", async () => {
    const gateway = queueGateway([JSON.stringify(CONTRACT), "```json\n" + JSON.stringify(OUTLINE_STAGE_TWO) + "\n```"]);
    const generator = new AiOutlineGenerator(gateway);
    const draft = await generator.generate({ userBrief: "我想学日语五十音", base: null });
    expect(outlineDraftSchema.safeParse(draft).success).toBe(true);
    expect(draft.title).toBe("日语五十音入门");
  });

  it("微调：现行大纲 JSON 与反馈进入两段 prompt（Contract 阶段携带现行契约）", async () => {
    const base = OUTLINE_STAGE_TWO;
    const gateway = queueGateway([JSON.stringify(CONTRACT), JSON.stringify(OUTLINE_STAGE_TWO)]);
    const generator = new AiOutlineGenerator(gateway);
    await generator.generate({ userBrief: "我想学日语五十音", references: [], base, feedback: "请增加口语练习" });
    expect(gateway.calls[0]!.user).toContain('"courseMode": "exam-prep"'); // 现行契约进入第一阶段
    expect(gateway.calls[0]!.user).toContain("请增加口语练习");
    expect(gateway.calls[1]!.user).toContain("日语五十音入门"); // 完整大纲进入上下文
    expect(gateway.calls[1]!.user).toContain("请增加口语练习");
    expect(gateway.calls[1]!.user).toContain("保留"); // 稳定 id 约定进入提示词
  });

  it("非法 JSON / Schema 不符（大纲阶段）→ AIGatewayError(INVALID_RESPONSE)", async () => {
    const badJson = new AiOutlineGenerator(queueGateway([JSON.stringify(CONTRACT), "这不是 JSON"]));
    await expect(badJson.generate({ userBrief: "x".repeat(10), base: null })).rejects.toMatchObject({ reason: "INVALID_RESPONSE" });

    const dupIds = { ...OUTLINE_STAGE_TWO, versionBlueprints: [OUTLINE_STAGE_TWO.versionBlueprints[0], { ...OUTLINE_STAGE_TWO.versionBlueprints[1], id: "v1" }] };
    const badSchema = new AiOutlineGenerator(queueGateway([JSON.stringify(CONTRACT), JSON.stringify(dupIds)]));
    await expect(badSchema.generate({ userBrief: "x".repeat(10), base: null })).rejects.toMatchObject({ reason: "INVALID_RESPONSE" });

    const missingTitle = new AiOutlineGenerator(queueGateway([JSON.stringify(CONTRACT), JSON.stringify({ description: "only description" })]));
    await expect(missingTitle.generate({ userBrief: "x".repeat(10), base: null })).rejects.toThrow(/返回字段：description/);
  });

  it("兼容 Dots 在 JSON 前后附带说明文字", async () => {
    const gateway = queueGateway([JSON.stringify(CONTRACT), `这是生成结果：
${JSON.stringify(OUTLINE_STAGE_TWO)}
以上。`]);
    const draft = await new AiOutlineGenerator(gateway).generate({ userBrief: "我想学日语五十音", base: null });
    expect(draft.title).toBe("日语五十音入门");
  });

  it("兼容大写 JSON 围栏与 BOM", async () => {
    const fenced = "```JSON\n" + JSON.stringify(OUTLINE_STAGE_TWO) + "\n```";
    const gateway = queueGateway([JSON.stringify(CONTRACT), String.fromCharCode(0xfeff) + fenced]);
    const draft = await new AiOutlineGenerator(gateway).generate({ userBrief: "我想学日语五十音", base: null });
    expect(draft.title).toBe("日语五十音入门");
  });

  it("网关失败原样上抛（服务层映射 AI_UNAVAILABLE，绝无模板回落）", async () => {
    const gateway: AIGateway = {
      complete: async () => {
        throw new AIGatewayError("REQUEST_FAILED", "连接超时");
      }
    };
    await expect(new AiOutlineGenerator(gateway).generate({ userBrief: "我想学日语", base: null })).rejects.toMatchObject({ reason: "REQUEST_FAILED" });
  });
});

describe("createOutlineGeneratorFromEnv（装配，绝不静默回落）", () => {
  it("未配置 → null；fake 显式开发模式 → FakeOutlineGenerator；配置网关 → AiOutlineGenerator", () => {
    expect(createOutlineGeneratorFromEnv({})).toBeNull();
    expect(createOutlineGeneratorFromEnv({ LEARNING_STUDIO_AI_BASE_URL: "https://x.example.com" })).toBeNull();
    expect(createOutlineGeneratorFromEnv({ LEARNING_STUDIO_OUTLINE_GENERATOR: "fake" })).toBeInstanceOf(FakeOutlineGenerator);
    const generator = createOutlineGeneratorFromEnv({
      LEARNING_STUDIO_AI_BASE_URL: "https://x.example.com/v1",
      LEARNING_STUDIO_AI_MODEL: "gpt-x"
    });
    expect(generator).toBeInstanceOf(AiOutlineGenerator);
  });
});

describe("ApprovedContract 绑定生成（Task 4：大纲消费已批准 Contract，不重新发明教学规则）", () => {
  it("approvedContract 存在时单次调用：不再发起第一阶段推导，prompt 携带完整已批准契约", async () => {
    const gateway = queueGateway([JSON.stringify(OUTLINE_STAGE_TWO)]);
    const generator = new AiOutlineGenerator(gateway);
    const draft = await generator.generate({
      userBrief: "系统复习一个认证考试",
      base: null,
      approvedContract: CONTRACT
    });

    expect(gateway.calls).toHaveLength(1); // 只有大纲阶段
    expect(gateway.calls[0]!.user).toContain("已批准");
    expect(gateway.calls[0]!.user).toContain('"courseMode": "exam-prep"');
    expect(draft.teachingNorms.learningDesign).toEqual(CONTRACT);
    expect(outlineDraftSchema.safeParse(draft).success).toBe(true);
  });

  it("approvedContract 下大纲未原样内嵌契约 → INVALID_RESPONSE（不静默替换教学规则）", async () => {
    const drifted = JSON.parse(JSON.stringify(OUTLINE_STAGE_TWO)) as { teachingNorms: { learningDesign: LearningDesignContract } };
    drifted.teachingNorms.learningDesign.courseMode = "language"; // 模型漂移：擅自改教学模式
    const gateway = queueGateway([JSON.stringify(drifted)]);
    const generator = new AiOutlineGenerator(gateway);
    await expect(
      generator.generate({ userBrief: "系统复习一个认证考试", base: null, approvedContract: CONTRACT })
    ).rejects.toMatchObject({ reason: "INVALID_RESPONSE" });
  });

  it("approvedContract 缺席时保持旧两阶段行为（shim 路径不变）", async () => {
    const gateway = queueGateway([JSON.stringify(CONTRACT), JSON.stringify(OUTLINE_STAGE_TWO)]);
    const generator = new AiOutlineGenerator(gateway);
    const draft = await generator.generate({ userBrief: "系统复习一个认证考试", base: null });
    expect(gateway.calls).toHaveLength(2);
    expect(draft.teachingNorms.learningDesign).toEqual(CONTRACT);
  });

  it("FakeOutlineGenerator 尊重 approvedContract：teachingNorms.learningDesign 原样内嵌", async () => {
    const generator = new FakeOutlineGenerator();
    const draft = await generator.generate({ userBrief: "任意主题", base: null, approvedContract: CONTRACT });
    expect(draft.teachingNorms.learningDesign).toEqual(CONTRACT);
    // 缺席时回落通用默认（旧行为不变）
    const legacy = await generator.generate({ userBrief: "任意主题", base: null });
    expect(legacy.teachingNorms.learningDesign.courseMode).toBe("generic-course");
  });
});
