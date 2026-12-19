import { describe, expect, it } from "vitest";
import { QUALITY_GATE_VERSION, runQualityGate } from "../../src/modules/generation/quality-gate.js";
import type { QuestionSet, VersionSnapshotContent } from "../../src/shared/version-contracts.js";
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

  it("检查 7：summary 空白 → QUALITY_GATE_FAILED", () => {
    expect(gate({ summaryForNextVersion: "  " }).ok).toBe(false);
  });
});
