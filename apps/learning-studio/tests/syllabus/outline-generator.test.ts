import { describe, expect, it, vi } from "vitest";
import { AiOutlineGenerator } from "../../src/modules/syllabus/ai-outline-generator.js";
import { FakeOutlineGenerator } from "../../src/modules/syllabus/outline-generator.js";
import { createOutlineGeneratorFromEnv } from "../../src/modules/syllabus/outline-provider.js";
import { outlineDraftSchema } from "../../src/modules/syllabus/syllabus-schema.js";
import { AIGatewayError, type AIGateway } from "../../src/modules/ai/ai-gateway.js";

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

function stubGateway(content: string): AIGateway & { complete: ReturnType<typeof vi.fn> } {
  return { complete: vi.fn(async () => content) };
}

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

describe("AiOutlineGenerator（真实 provider 适配）", () => {
  it("首次生成：prompt 含 brief；合法 JSON（含代码围栏）解析为 OutlineDraft", async () => {
    const gateway = stubGateway("```json\n" + JSON.stringify(VALID_DRAFT) + "\n```");
    const generator = new AiOutlineGenerator(gateway);
    const draft = await generator.generate({ userBrief: "我想学日语五十音", base: null });
    expect(outlineDraftSchema.safeParse(draft).success).toBe(true);
    expect(draft.title).toBe("日语五十音入门");
    const call = gateway.complete.mock.calls[0][0] as { system: string; user: string };
    expect(call.system).toContain("大纲");
    expect(call.system).toContain("顶层必须包含 title");
    expect(call.user).toContain("我想学日语五十音");
  });

  it("微调：prompt 携带完整现行大纲 JSON 与反馈（整份再生上下文）", async () => {
    const gateway = stubGateway(JSON.stringify(VALID_DRAFT));
    const generator = new AiOutlineGenerator(gateway);
    await generator.generate({ userBrief: "我想学日语五十音", base: VALID_DRAFT, feedback: "请增加口语练习" });
    const call = gateway.complete.mock.calls[0][0] as { user: string };
    expect(call.user).toContain("日语五十音入门"); // 完整大纲进入上下文
    expect(call.user).toContain("请增加口语练习");
    expect(call.user).toContain("保留"); // 稳定 id 约定进入提示词
  });

  it("非法 JSON / Schema 不符 → AIGatewayError(INVALID_RESPONSE)", async () => {
    const badJson = new AiOutlineGenerator(stubGateway("这不是 JSON"));
    await expect(badJson.generate({ userBrief: "x".repeat(10), base: null })).rejects.toMatchObject({ reason: "INVALID_RESPONSE" });

    const dupIds = { ...VALID_DRAFT, versionBlueprints: [VALID_DRAFT.versionBlueprints[0], { ...VALID_DRAFT.versionBlueprints[1], id: "v1" }] };
    const badSchema = new AiOutlineGenerator(stubGateway(JSON.stringify(dupIds)));
    await expect(badSchema.generate({ userBrief: "x".repeat(10), base: null })).rejects.toMatchObject({ reason: "INVALID_RESPONSE" });

    const missingTitle = new AiOutlineGenerator(stubGateway(JSON.stringify({ description: "only description" })));
    await expect(missingTitle.generate({ userBrief: "x".repeat(10), base: null })).rejects.toThrow(/返回字段：description/);
  });

  it("兼容 Dots 在 JSON 前后附带说明文字", async () => {
    const wrapped = new AiOutlineGenerator(stubGateway(`这是生成结果：\n${JSON.stringify(VALID_DRAFT)}\n以上。`));
    const draft = await wrapped.generate({ userBrief: "我想学日语五十音", base: null });
    expect(draft.title).toBe("日语五十音入门");
  });

  it("兼容大写 JSON 围栏与 BOM", async () => {
    const fenced = new AiOutlineGenerator(stubGateway(String.fromCharCode(0xfeff) + `\`\`\`JSON\n${JSON.stringify(VALID_DRAFT)}\n\`\`\`\n`));
    const draft = await fenced.generate({ userBrief: "我想学日语五十音", base: null });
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
