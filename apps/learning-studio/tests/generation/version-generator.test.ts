import { describe, expect, it, vi } from "vitest";
import { AIGatewayError, type AIGateway } from "../../src/modules/ai/ai-gateway.js";
import { runQualityGate } from "../../src/modules/generation/quality-gate.js";
import { FakeVersionGenerator } from "../../src/modules/generation/version-generator.js";
import type { VersionGenerationStrategy, VersionGenerationContext } from "../../src/modules/generation/version-generator.js";
import { OneShotVersionGenerator } from "../../src/modules/generation/oneshot-version-generator.js";
import { createVersionGeneratorFromEnv } from "../../src/modules/generation/version-generator-provider.js";
import type { TeachingNorms, VersionBlueprint } from "../../src/shared/syllabus-contracts.js";
import { normalizeTeachingNorms } from "../../src/modules/syllabus/teaching-norms.js";

const BLUEPRINT: VersionBlueprint = {
  id: "v1",
  title: "平假名基础",
  introduction: "认识平假名的由来与发音。",
  learningGoal: "能读能写 46 个平假名。",
  scope: "平假名清音与基本拗音。",
  estimatedStudyTime: "约 3 课时",
  boundaries: { professional: [], safety: ["不提供医疗建议"], copyright: [] }
};

const NORMS: TeachingNorms = normalizeTeachingNorms({
  languageStyle: "简体中文讲解，保留假名原文",
  perInteractionLoad: { maxNewVocabulary: 10, maxGrammarPoints: 2 },
  interactionRules: ["先给正文再给练习最后解析"],
  requiredContentSections: ["概念讲解", "示例", "小结"]
});

/** 负载覆盖夹具：声明指定上限的 legacy 规范（经归一化 → loadRules）。 */
function normsWithCaps(maxNewVocabulary: number, maxGrammarPoints: number): TeachingNorms {
  return normalizeTeachingNorms({
    languageStyle: NORMS.languageStyle,
    perInteractionLoad: { maxNewVocabulary, maxGrammarPoints },
    interactionRules: NORMS.interactionRules,
    requiredContentSections: NORMS.requiredContentSections
  });
}

function makeContext(overrides: Partial<VersionGenerationContext> = {}): VersionGenerationContext {
  return { blueprint: BLUEPRINT, teachingNorms: NORMS, learningDesign: NORMS.learningDesign, previousSummaries: [], ...overrides };
}

function stubGateway(content: string): AIGateway & { complete: ReturnType<typeof vi.fn> } {
  return { complete: vi.fn(async () => content) };
}

describe("FakeVersionGenerator（确定性，仅测试/显式开发模式）", () => {
  const generator = new FakeVersionGenerator();

  it("输出整体通过机器质量门（gate sb-mvp-1 七项）", async () => {
    const payload = await generator.generate(makeContext());
    const result = runQualityGate({
      content: payload.content,
      questions: payload.questions,
      blueprint: BLUEPRINT,
      teachingNorms: NORMS,
      learningDesign: NORMS.learningDesign,
      summaryForNextVersion: payload.summaryForNextVersion
    });
    expect(result.ok).toBe(true);
  });

  it("结构由契约驱动：规则形态决定必做题型与 completionRule；self-check 声明追加检查点", async () => {
    // NORMS（legacy 归一化）：formats=["single-choice"]、progression 空 → 单活动 + required 单选
    const payload = await generator.generate(makeContext());
    const content = payload.content as {
      activities: Array<{
        id: string;
        title: string;
        completionRule: { type: string };
        questionBindings: Array<{ bindingId: string; questionId: string; required: boolean; placement: unknown }>;
      }>;
    };
    const questions = payload.questions as { questions: Array<{ id: string; type: string }> };
    expect(content.activities.map((activity) => activity.completionRule.type)).toEqual(["required-questions-correct"]);
    const questionTypeById = new Map(questions.questions.map((question) => [question.id, question.type]));
    const bindings = content.activities.flatMap((activity) => activity.questionBindings);
    expect(bindings).toHaveLength(1);
    expect(bindings[0]!.required).toBe(true);
    expect(bindings[0]!.placement).toBe("activity-end");
    expect(questionTypeById.get(bindings[0]!.questionId)).toBe("single-choice");

    // 契约声明 multiple-choice + self-check + 两阶段 progression → 必做变多选、追加检查点
    const multiNorms: TeachingNorms = {
      ...NORMS,
      learningDesign: {
        ...NORMS.learningDesign,
        assessment: { purpose: "p", formats: ["multiple-choice", "self-check"], relationshipPattern: "activity-end", feedbackMode: "rule" },
        progression: [
          { stage: "筑基", purpose: "建立框架", expectedEvidence: ["能复述框架"] },
          { stage: "实 战", purpose: "应用方法", expectedEvidence: ["能独立解题"] }
        ]
      }
    };
    const multi = await generator.generate(makeContext({ teachingNorms: multiNorms, learningDesign: multiNorms.learningDesign }));
    const multiContent = multi.content as typeof content;
    expect(multiContent.activities.map((activity) => activity.title)).toEqual(["筑基", "实 战", "版本小结检查点"]); // learningUnit.label 进入检查点标题
    expect(multiContent.activities.map((activity) => activity.completionRule.type)).toEqual([
      "content-read",
      "required-questions-correct",
      "review-checkpoint"
    ]);
    const multiQuestions = (multi.questions as { questions: Array<{ id: string; type: string }> }).questions;
    const multiTypeById = new Map(multiQuestions.map((question) => [question.id, question.type]));
    const requiredBindings = multiContent.activities.flatMap((activity) => activity.questionBindings).filter((binding) => binding.required);
    expect(requiredBindings).toHaveLength(1);
    expect(multiTypeById.get(requiredBindings[0]!.questionId)).toBe("multiple-choice");
  });

  it("内容锚定 blueprint（title/learningGoal/scope 出现在快照文本中）并覆盖 requiredContentSections", async () => {
    const payload = await generator.generate(makeContext());
    const haystack = JSON.stringify({ content: payload.content }).toLowerCase();
    expect(haystack).toContain(BLUEPRINT.title.toLowerCase());
    expect(haystack).toContain(BLUEPRINT.learningGoal.toLowerCase());
    for (const section of NORMS.requiredContentSections) {
      expect(haystack).toContain(section.toLowerCase());
    }
  });

  it("teachingNorms 负载上限被遵守（maxNewVocabulary=0 / maxGrammarPoints=0 时无对应块）", async () => {
    const caps = normsWithCaps(0, 0);
    const payload = await generator.generate(
      makeContext({ teachingNorms: caps, learningDesign: caps.learningDesign })
    );
    const result = runQualityGate({
      content: payload.content,
      questions: payload.questions,
      blueprint: BLUEPRINT,
      teachingNorms: caps,
      learningDesign: caps.learningDesign,
      summaryForNextVersion: payload.summaryForNextVersion
    });
    expect(result.ok).toBe(true);
    const haystack = JSON.stringify(payload.content);
    expect(haystack).not.toContain("vocabulary-grid");
    expect(haystack).not.toContain("grammar-pattern");
  });

  it("相同上下文确定性（两次 deep equal）；previousSummaries 进入输出且改变结果", async () => {
    const a = await generator.generate(makeContext());
    const b = await generator.generate(makeContext());
    expect(a).toEqual(b);

    const withPrev = await generator.generate(makeContext({ previousSummaries: ["v1 摘要：学会五十音"] }));
    expect(withPrev).not.toEqual(a);
    expect(JSON.stringify(withPrev.content)).toContain("v1 摘要：学会五十音");
  });

  it("summaryForNextVersion 非空且 ≤4000", async () => {
    const payload = await generator.generate(makeContext());
    expect(payload.summaryForNextVersion.length).toBeGreaterThan(0);
    expect(payload.summaryForNextVersion.length).toBeLessThanOrEqual(4000);
  });
});

describe("OneShotVersionGenerator（真实 provider 适配）", () => {
  const VALID_PAYLOAD = {
    activities: [
      {
        id: "v1-act-1",
        title: "概念导入",
        kind: "orientation",
        purpose: "建立最小概念地基",
        contentBlocks: [{ type: "heading", blockId: "v1-act-1-b1", level: 1, text: "概念讲解" }],
        questionBindings: [],
        completionRule: { type: "content-read" }
      }
    ],
    questions: [
      {
        id: "v1-q-1",
        type: "self-check",
        prompt: "你能复述学习目标吗？",
        feedback: { correct: "很好", incorrect: "再试一次" },
        knowledgePointIds: [],
        reviewable: false,
        rubric: ["能说出核心目标"]
      }
    ],
    summaryForNextVersion: "本版完成了概念导入。"
  };

  it("prompt 携带 Contract/blueprint/norms/boundaries/previousSummaries，且无语言/编程模板污染", async () => {
    const gateway = stubGateway(JSON.stringify(VALID_PAYLOAD));
    const generator = new OneShotVersionGenerator(gateway);
    await generator.generate(makeContext({ previousSummaries: ["前版摘要"] }));

    const call = gateway.complete.mock.calls[0][0] as { system: string; user: string };
    expect(call.system).toContain("JSON");
    expect(call.system).toContain("LearningDesignContract"); // 契约驱动
    // 学科模板禁令（spec 2026-09-14：不得默认语言/编程教学动作）
    expect(call.system).not.toContain("小代码块");
    expect(call.system).not.toContain("小实验");
    expect(call.system).not.toContain("【回忆检查点】");
    expect(call.system).not.toContain("Lesson");
    expect(call.user).toContain("平假名基础");
    expect(call.user).toContain("能读能写 46 个平假名");
    expect(call.user).toContain("不提供医疗建议"); // boundaries 进约束
    expect(call.user).toContain("前版摘要");
    expect(call.user).toContain('"courseMode"'); // Contract 进入 user payload
    expect(call.user).toContain("不得"); // 布局/内容禁令
  });

  it("exam-prep 契约排除词汇/语法/代码 → Fake 输出不含对应块（模板污染回归）", async () => {
    const examNorms: TeachingNorms = {
      ...NORMS,
      learningDesign: {
        ...NORMS.learningDesign,
        courseMode: "exam-prep",
        contentPolicy: {
          requiredSections: ["案例题组"],
          optionalSections: [],
          excludedSections: ["代码块", "词汇", "语法"],
          loadRules: []
        }
      },
      requiredContentSections: ["案例题组"] // 由契约推导（spec §5.2），与 Contract 一致
    };
    const payload = await new FakeVersionGenerator().generate(
      makeContext({ teachingNorms: examNorms, learningDesign: examNorms.learningDesign })
    );
    const serialized = JSON.stringify(payload.content);
    expect(serialized).not.toContain("vocabulary-grid");
    expect(serialized).not.toContain("grammar-pattern");
    expect(serialized).not.toContain('"type":"code"');
  });

  it("合法 JSON（含代码围栏）解析为 payload；summary 非字符串 → INVALID_RESPONSE", async () => {
    const fenced = stubGateway("```json\n" + JSON.stringify(VALID_PAYLOAD) + "\n```");
    const generator = new OneShotVersionGenerator(fenced);
    const payload = await generator.generate(makeContext());
    expect((payload.content as { activities: unknown[] }).activities).toHaveLength(1);
    expect(payload.summaryForNextVersion).toBe("本版完成了概念导入。");

    const badSummary = stubGateway(JSON.stringify({ ...VALID_PAYLOAD, summaryForNextVersion: 42 }));
    await expect(new OneShotVersionGenerator(badSummary).generate(makeContext())).rejects.toMatchObject({
      reason: "INVALID_RESPONSE"
    });
  });

  it("非法 JSON → AIGatewayError(INVALID_RESPONSE)（Job 层映射 SCHEMA_FAILED）；网关失败原样上抛", async () => {
    const bad = new OneShotVersionGenerator(stubGateway("这不是 JSON"));
    await expect(bad.generate(makeContext())).rejects.toMatchObject({ reason: "INVALID_RESPONSE" });

    const gateway: AIGateway = {
      complete: async () => {
        throw new AIGatewayError("REQUEST_FAILED", "连接超时");
      }
    };
    await expect(new OneShotVersionGenerator(gateway).generate(makeContext())).rejects.toMatchObject({ reason: "REQUEST_FAILED" });
  });

  it("实现 VersionGenerationStrategy seam", async () => {
    const generator: VersionGenerationStrategy = new OneShotVersionGenerator(stubGateway(JSON.stringify(VALID_PAYLOAD)));
    const payload = await generator.generate(makeContext());
    expect(payload.summaryForNextVersion).toBeTruthy();
  });

  it("INVALID_RESPONSE 带形状诊断（顶层键 / 输出规模 / finish_reason），不含模型正文", async () => {
    const messageOf = async (generator: OneShotVersionGenerator): Promise<string> => {
      try {
        await generator.generate(makeContext());
      } catch (error) {
        expect(error).toMatchObject({ reason: "INVALID_RESPONSE" });
        return (error as Error).message;
      }
      throw new Error("expected rejection");
    };

    // 形状不符：模型给了别的顶层结构 → 报出实际顶层键，正文不进错误信息
    const oddShape = await messageOf(
      new OneShotVersionGenerator(stubGateway(JSON.stringify({ id: "v1-act-1", title: "模型正文不应进入错误信息", kind: "orientation" })))
    );
    expect(oddShape).toMatch(/^AI Version 输出缺少 activities\/questions 数组（顶层键 id\/title\/kind（共 3 个）；模型输出 \d+ 字符）$/);
    expect(oddShape).not.toContain("模型正文不应进入错误信息");

    // 截断：整份 JSON 不配平 → extractJson 退回首个配平的嵌套对象（这里是第一个内容块）
    const whole = JSON.stringify(VALID_PAYLOAD);
    const truncated = await messageOf(new OneShotVersionGenerator(stubGateway(whole.slice(0, whole.indexOf('"questionBindings"')))));
    expect(truncated).toContain("顶层键 type/blockId/level/text（共 4 个）");

    // 顶层不是对象 / summary 非法：同样带上规模信息
    expect(await messageOf(new OneShotVersionGenerator(stubGateway("[1,2]")))).toContain("解析结果为数组（2 项）");
    expect(await messageOf(new OneShotVersionGenerator(stubGateway("这不是 JSON")))).toMatch(/^AI Version 输出不是合法 JSON（模型输出 8 字符）$/);
    expect(await messageOf(new OneShotVersionGenerator(stubGateway(JSON.stringify({ ...VALID_PAYLOAD, summaryForNextVersion: 42 }))))).toMatch(/summaryForNextVersion 字符串（模型输出 \d+ 字符）$/);

    // 流式进度带 finish_reason 时一并报出（截断的直接证据）
    const cutOff: AIGateway = {
      complete: async (_request, options) => {
        options?.onProgress?.({
          startedAt: "2026-12-20T00:00:00.000Z", firstByteAt: null, lastDataAt: null, doneAt: null,
          bytesReceived: 0, contentCharacters: 0, reasoningCharacters: 0, finishReason: "length"
        });
        return "```json\n{}";
      }
    };
    expect(await messageOf(new OneShotVersionGenerator(cutOff))).toContain("模型输出 10 字符，finish_reason=length");
  });
});

describe("createVersionGeneratorFromEnv（装配，绝不静默回落）", () => {
  it("未配置 → null；fake 显式开发模式 → Fake；配置网关 → OneShot", () => {
    expect(createVersionGeneratorFromEnv({})).toBeNull();
    expect(createVersionGeneratorFromEnv({ LEARNING_STUDIO_AI_BASE_URL: "https://x.example.com" })).toBeNull();
    expect(createVersionGeneratorFromEnv({ LEARNING_STUDIO_VERSION_GENERATOR: "fake" })).toBeInstanceOf(FakeVersionGenerator);
    expect(
      createVersionGeneratorFromEnv({ LEARNING_STUDIO_AI_BASE_URL: "https://x.example.com/v1", LEARNING_STUDIO_AI_MODEL: "gpt-x" })
    ).toBeInstanceOf(OneShotVersionGenerator);
  });
});
