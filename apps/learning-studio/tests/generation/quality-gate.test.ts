import { describe, expect, it } from "vitest";
import { QUALITY_GATE_VERSION, runQualityGate } from "../../src/modules/generation/quality-gate.js";
import type { ContentBlock, QuestionSet, VersionSnapshotContent } from "../../src/shared/version-contracts.js";
import type { TeachingNorms, VersionBlueprint } from "../../src/shared/syllabus-contracts.js";
import { normalizeTeachingNorms } from "../../src/modules/syllabus/teaching-norms.js";

const blueprint: VersionBlueprint = {
  id: "v1",
  title: "五十音入门",
  introduction: "介绍",
  learningGoal: "目标",
  scope: "范围",
  estimatedStudyTime: "30 分钟",
  boundaries: { professional: ["不说俚语"], safety: [], copyright: [] }
};

const norms: TeachingNorms = normalizeTeachingNorms({
  languageStyle: "友好、循序渐进",
  perInteractionLoad: { maxNewVocabulary: 5, maxGrammarPoints: 2 },
  interactionRules: ["每次只引入一个新概念"],
  requiredContentSections: ["五十音"]
});

function makeContent(): VersionSnapshotContent {
  return {
    activities: [
      {
        id: "v1-step-1",
        title: "五十音总览",
        kind: "orientation",
        purpose: "建立整体认知",
        contentBlocks: [
          { type: "prose", blockId: "blk-1", paragraphs: ["五十音是日语的字母表，共 46 个基础假名。"] },
          { type: "vocabulary-grid", blockId: "blk-2", entries: [{ term: "あ", reading: "a", meaning: "元音 a" }] }
        ],
        questionBindings: [],
        completionRule: { type: "content-read" }
      }
    ]
  };
}

function makeQuestions(): QuestionSet {
  return {
    questions: [
      {
        id: "q1",
        prompt: "「あ」的罗马字是？",
        feedback: { correct: "正确。", incorrect: "再想想。" },
        knowledgePointIds: [],
        reviewable: true,
        type: "single-choice",
        choices: [
          { id: "c1", text: "a" },
          { id: "c2", text: "i" }
        ],
        correctChoiceId: "c1"
      }
    ]
  };
}

/** 在首个 Activity 末尾追加内容块（保留原有「五十音」段落，检查 4 不受影响）。 */
function withBlocks(blocks: ContentBlock[]): VersionSnapshotContent {
  const content = makeContent();
  content.activities[0]!.contentBlocks.push(...blocks);
  return content;
}

function gate(overrides: Partial<Parameters<typeof runQualityGate>[0]> = {}) {
  return runQualityGate({
    content: makeContent(),
    questions: makeQuestions(),
    blueprint,
    teachingNorms: norms,
    learningDesign: norms.learningDesign,
    summaryForNextVersion: "完成了五十音总览。",
    ...overrides
  });
}

describe("quality-gate（SB-3：B.4 七项 MVP）", () => {
  it("合法快照全绿：ok=true、gateVersion=sb-mvp-1、返回解析后的 content/questions", () => {
    const result = gate();
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.gateVersion).toBe(QUALITY_GATE_VERSION);
      expect(result.checkedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      expect(result.content.activities[0]?.title).toBe("五十音总览");
    }
  });

  it("检查 1：schema 违例（未知 block 类型）→ SCHEMA_FAILED，不落盘由调用方保证", () => {
    const raw = makeContent() as unknown as { activities: Array<Record<string, unknown>> };
    raw.activities[0]!.contentBlocks = [{ type: "mystery", blockId: "blk-x" }];
    const result = gate({ content: raw });
    expect(result).toMatchObject({ ok: false, errorCode: "SCHEMA_FAILED" });
  });

  it("检查 1：引用闭合破坏（anchorBlockId 悬空）→ SCHEMA_FAILED（引用完整性归检查 1，B.4）", () => {
    const content = makeContent();
    content.activities[0]!.questionBindings = [
      { bindingId: "bd-1", questionId: "q1", placement: { anchorBlockId: "blk-none" }, required: false, order: 0 }
    ];
    expect(gate({ content })).toMatchObject({ ok: false, errorCode: "SCHEMA_FAILED" });
  });

  it("检查 2：Activity 既无内容块也无绑定题 → QUALITY_GATE_FAILED", () => {
    const content = makeContent();
    content.activities[0]!.contentBlocks = [];
    expect(gate({ content })).toMatchObject({ ok: false, errorCode: "QUALITY_GATE_FAILED" });
  });

  it("检查 3（MVP 降级）：choice 文本空白 → QUALITY_GATE_FAILED", () => {
    const questions = makeQuestions();
    questions.questions[0] = {
      ...questions.questions[0]!,
      type: "single-choice",
      choices: [
        { id: "c1", text: "   " },
        { id: "c2", text: "i" }
      ]
    } as QuestionSet["questions"][number];
    expect(gate({ questions })).toMatchObject({ ok: false, errorCode: "QUALITY_GATE_FAILED" });
  });

  it("检查 4：requiredContentSections 未覆盖 / 词汇负载超限 → issue", () => {
    const missing = gate({ teachingNorms: { ...norms, requiredContentSections: ["片假名"] } });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.issues.join(";")).toContain("片假名");

    const content = makeContent();
    (content.activities[0]!.contentBlocks[1] as { entries: unknown[] }).entries = Array.from({ length: 6 }, (_, index) => ({
      term: `假名${index}`,
      reading: "a",
      meaning: "元音"
    }));
    const overloaded = gate({ content });
    expect(overloaded.ok).toBe(false);
    if (!overloaded.ok) expect(overloaded.issues.join(";")).toContain("上限");
  });

  it("检查 5：禁用词表非空且命中 → issue；空表=通过", () => {
    const hit = gate({ bannedTerms: ["字母表"] });
    expect(hit.ok).toBe(false);
    expect(gate({ bannedTerms: [] }).ok).toBe(true);
  });

  it("检查 6：领域规则注册表缺省通过；注入的 checker 失败 → issue", () => {
    expect(gate({ domainRuleCheckers: [] }).ok).toBe(true);
    const result = gate({
      domainRuleCheckers: [() => ["domain rule violated: 对话表必须成对"]]
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues).toContain("domain rule violated: 对话表必须成对");
  });

  it("检查 4b：Contract requiredSections 内容未覆盖 → issue（Contract 板块不得遗漏）", () => {
    const result = gate({
      learningDesign: {
        ...norms.learningDesign,
        contentPolicy: { ...norms.learningDesign.contentPolicy, requiredSections: ["案例题组"] }
      },
      teachingNorms: { ...norms, requiredContentSections: ["案例题组"] }
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues.join(";")).toContain("contentPolicy.requiredSections 未覆盖：案例题组");
  });

  it("检查 0（Contract 门）：契约自身不自洽 → QUALITY_GATE_FAILED 且先于内容检查", () => {
    const conflicted = {
      ...norms.learningDesign,
      contentPolicy: { ...norms.learningDesign.contentPolicy, requiredSections: ["五十音"], excludedSections: ["五十音"] }
    };
    const result = gate({ learningDesign: conflicted });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errorCode).toBe("QUALITY_GATE_FAILED");
      expect(result.issues.join(";")).toContain("冲突");
    }
  });

  it("检查 5b：excludedSections 文本命中内容 → QUALITY_GATE_FAILED", () => {
    const result = gate({
      learningDesign: {
        ...norms.learningDesign,
        contentPolicy: { ...norms.learningDesign.contentPolicy, excludedSections: ["字母表"] }
      }
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues.join(";")).toContain("字母表");
  });

  it("检查 5b：字面禁止声明豁免与 adaptive 门共用——仅 prose / summary 的独立「请勿用于 X。」不命中，其余提及照常命中", () => {
    const excluded = {
      ...norms.learningDesign,
      contentPolicy: { ...norms.learningDesign.contentPolicy, excludedSections: ["实盘交易"] }
    };
    // 真实样本句式（2026-10-11 adaptive 误报的同一句）：独立的禁止用途声明不是排除板块内容
    expect(gate({ learningDesign: excluded, content: withBlocks([{ type: "prose", blockId: "blk-3", paragraphs: ["本内容仅为教育目的，不构成投资建议，请勿用于实盘交易。"] }]) }).ok).toBe(true);
    expect(gate({ learningDesign: excluded, content: withBlocks([{ type: "summary", blockId: "blk-3", points: ["请勿用于实盘交易。"] }]) }).ok).toBe(true);
    // 肯定提及 / 带引号 / 非 prose·summary 块（heading）：照常命中
    expect(gate({ learningDesign: excluded, content: withBlocks([{ type: "prose", blockId: "blk-3", paragraphs: ["下面介绍实盘交易的入门技巧。"] }]) }).ok).toBe(false);
    expect(gate({ learningDesign: excluded, content: withBlocks([{ type: "prose", blockId: "blk-3", paragraphs: ["原则是“请勿用于实盘交易”。"] }]) }).ok).toBe(false);
    expect(gate({ learningDesign: excluded, content: withBlocks([{ type: "heading", blockId: "blk-3", level: 2, text: "请勿用于实盘交易。" }]) }).ok).toBe(false);
  });

  it("检查 5：句子式边界被整句复述成声明不算越界（2026-12-20 真实 v2 安全提示误拒）；词条与反转引导保持严格", () => {
    const safety = "日食观测具有潜在的眼部伤害风险，本课程仅作原理科普，不提供任何实际裸眼观测或仪器使用指导。";
    const withText = (text: string): VersionSnapshotContent =>
      withBlocks([{ type: "callout", blockId: "blk-3", tone: "warning", text }]);
    // 独立提示块 / 段末整句复述 / 冒号引导 / 整句后接补充提醒：都是在遵守这条边界
    expect(gate({ bannedTerms: [safety], content: withText(safety) }).ok).toBe(true);
    expect(gate({ bannedTerms: [safety], content: withText(`观测日食前必须了解风险。${safety}`) }).ok).toBe(true);
    expect(gate({ bannedTerms: [safety], content: withText(`安全提示：${safety}`) }).ok).toBe(true);
    expect(gate({ bannedTerms: [safety], content: withText(`${safety}请务必使用专业滤光片。`) }).ok).toBe(true);
    // 反转引导 / 带引号：不豁免
    const reversed = gate({ bannedTerms: [safety], content: withText(`下面这句话不对：${safety}`) });
    expect(reversed.ok).toBe(false);
    if (!reversed.ok) expect(reversed.issues).toContain(`边界禁用词命中：${safety}`);
    expect(gate({ bannedTerms: [safety], content: withText(`“${safety}”`) }).ok).toBe(false);
    // 词条式边界：逐字严格（行为不变）
    expect(gate({ bannedTerms: ["实盘交易"], content: withText("下面介绍实盘交易技巧。") }).ok).toBe(false);
    // 不以句末标点收尾的规则句（大纲对敏感主题的必含声明）：只有整句独立出现才豁免，被接续成半句仍命中
    const mandated = "内容为学习与象征性分析，不构成专业建议；避免绝对化与宿命论表达";
    expect(gate({ bannedTerms: [mandated], content: withText(mandated) }).ok).toBe(true);
    expect(gate({ bannedTerms: [mandated], content: withText(`${mandated}是本课程的底线。`) }).ok).toBe(false);
    // 短句式条目同样只在整句复述时豁免：嵌在别的句子里仍命中
    expect(gate({ bannedTerms: ["本课程不提供医疗建议。"], content: withText("请注意，本课程不提供医疗建议。") }).ok).toBe(true);
    expect(gate({ bannedTerms: ["本课程不提供医疗建议。"], content: withText("我们承诺本课程不提供医疗建议。") }).ok).toBe(false);
  });

  it("检查 7：summary 空白 → QUALITY_GATE_FAILED", () => {
    expect(gate({ summaryForNextVersion: "  " }).ok).toBe(false);
  });
});
