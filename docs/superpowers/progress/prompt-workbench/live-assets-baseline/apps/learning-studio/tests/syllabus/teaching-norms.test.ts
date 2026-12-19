import { describe, expect, it } from "vitest";
import { normalizeTeachingNorms } from "../../src/modules/syllabus/teaching-norms.js";
import { parseSyllabusDraft, parseSyllabusRevisionContent } from "../../src/modules/syllabus/syllabus-schema.js";
import type { LearningDesignContract, TeachingNorms } from "../../src/shared/syllabus-contracts.js";

/** 规范 Contract 夹具：字段组齐全，按用例覆写 learningDesign。 */
export function makeCanonicalTeachingNorms(
  learningDesignOverrides: Partial<LearningDesignContract> = {},
  normsOverrides: Partial<Omit<TeachingNorms, "learningDesign">> = {}
): TeachingNorms {
  return {
    languageStyle: "简体中文讲解",
    learningDesign: {
      courseMode: "exam-prep",
      learnerLevel: "中级",
      competencyGoal: "能分析案例并解释判断依据",
      competencyVerbs: ["分析", "解释"],
      progression: [
        { stage: "基础", purpose: "建立概念框架", expectedEvidence: ["能复述核心概念"] }
      ],
      learningUnit: { label: "版本", rationale: "按主题聚合", expectedScope: "2-4 个主题" },
      assessment: {
        purpose: "验证能力达成",
        formats: ["single-choice", "case-set"],
        relationshipPattern: "activity-end",
        feedbackMode: "rule"
      },
      contentPolicy: {
        requiredSections: ["案例题组"],
        optionalSections: [],
        excludedSections: ["代码块"],
        loadRules: []
      },
      interactionPolicy: { pacing: "stepwise", attemptBeforeFeedback: true, progressionRule: "先作答再反馈" },
      masteryPolicy: {
        completionEvidence: ["activity-completion"],
        masteryEvidence: ["closed-book-recall"],
        reviewTrigger: "incorrect-or-low-confidence",
        promotionRule: "completion-does-not-imply-mastery"
      },
      grounding: { userSources: [], authorityBoundary: "用户提供资料为准", freshnessRequirement: "无" },
      ...learningDesignOverrides
    },
    interactionRules: ["先讲概念再练习"],
    requiredContentSections: ["案例题组"],
    ...normsOverrides
  };
}

describe("normalizeTeachingNorms（Task 1：旧教学规范 → 通用 Contract 归一化）", () => {
  it("读入 legacy teachingNorms 时派生通用 learningDesign（generic-course 语义）", () => {
    const norms = normalizeTeachingNorms({
      languageStyle: "简体中文",
      perInteractionLoad: { maxNewVocabulary: 2, maxGrammarPoints: 1 },
      interactionRules: ["先讲概念"],
      requiredContentSections: ["概念讲解", "小结"]
    });

    expect(norms.learningDesign.courseMode).toBe("legacy-course");
    expect(norms.learningDesign.contentPolicy.requiredSections).toEqual(["概念讲解", "小结"]);
    expect(norms.learningDesign.contentPolicy.loadRules).toEqual([
      { metric: "vocabulary-entry-count", target: "vocabulary-grid.entries", maximum: 2, unit: "entries" },
      { metric: "grammar-pattern-count", target: "grammar-pattern", maximum: 1, unit: "blocks" }
    ]);
    // 其余 Contract 字段组齐备（确定性占位），grounding.userSources 为空
    expect(norms.learningDesign.grounding.userSources).toEqual([]);
    expect(norms.languageStyle).toBe("简体中文");
    expect(norms.interactionRules).toEqual(["先讲概念"]);
  });

  it("规范 teachingNorms 原样保留 learningDesign，不添加语言默认", () => {
    const canonical = makeCanonicalTeachingNorms({
      courseMode: "exam-prep",
      contentPolicy: { requiredSections: ["案例题组"], optionalSections: [], excludedSections: ["代码块"], loadRules: [] }
    });

    expect(normalizeTeachingNorms(canonical)).toEqual(canonical);
  });

  it("规范 teachingNorms 缺失 interactionPolicy/masteryPolicy 时读取边界注入固定默认（spec 2026-09-21 §13）", () => {
    const withPolicies = makeCanonicalTeachingNorms();
    const stripped = JSON.parse(JSON.stringify(withPolicies)) as TeachingNorms & {
      learningDesign: LearningDesignContract & { interactionPolicy?: unknown; masteryPolicy?: unknown };
    };
    delete stripped.learningDesign.interactionPolicy;
    delete stripped.learningDesign.masteryPolicy;

    const normalized = normalizeTeachingNorms(stripped);
    expect(normalized.learningDesign.interactionPolicy).toEqual({
      pacing: "stepwise",
      attemptBeforeFeedback: false,
      progressionRule: "complete-current-activity-before-next"
    });
    expect(normalized.learningDesign.masteryPolicy).toEqual({
      completionEvidence: ["activity-completion"],
      masteryEvidence: ["explicit-review"],
      reviewTrigger: "incorrect-or-low-confidence",
      promotionRule: "completion-does-not-imply-mastery"
    });
    // 已有字段不受影响；不改写传入对象
    expect(normalized.learningDesign.courseMode).toBe("exam-prep");
    expect((stripped.learningDesign as { interactionPolicy?: unknown }).interactionPolicy).toBeUndefined();
  });

  it("同时缺失 learningDesign 与 perInteractionLoad → 抛描述性错误（store fail-closed）", () => {
    expect(() =>
      normalizeTeachingNorms({ languageStyle: "x", interactionRules: [], requiredContentSections: [] })
    ).toThrow(/learningDesign|perInteractionLoad/);
  });

  it("parseSyllabusDraft / parseSyllabusRevisionContent：legacy 原始 JSON 读入即归一化", () => {
    const legacyDraft = {
      courseId: "c0123456789abcdef",
      userBrief: "我想学日语",
      title: "日语入门",
      description: "d",
      teachingNorms: {
        languageStyle: "简体中文",
        perInteractionLoad: { maxNewVocabulary: 10, maxGrammarPoints: 2 },
        interactionRules: [],
        requiredContentSections: ["概念讲解"]
      },
      versionBlueprints: [
        {
          id: "v1",
          title: "基础",
          introduction: "i",
          learningGoal: "g",
          scope: "s",
          estimatedStudyTime: "1 小时",
          boundaries: { professional: [], safety: [], copyright: [] }
        }
      ],
      draftRevision: 0,
      updatedAt: "2026-09-14T00:00:00.000Z"
    };
    const parsed = parseSyllabusDraft(legacyDraft);
    expect(parsed?.teachingNorms.learningDesign.courseMode).toBe("legacy-course");
    expect(parsed?.teachingNorms.learningDesign.contentPolicy.loadRules[0]).toMatchObject({ maximum: 10 });
    // 非法输入 → null（不抛），供 store 维持 fail-closed 语义
    expect(parseSyllabusDraft({ nope: true })).toBeNull();

    const revision = {
      description: "d",
      userBrief: "我想学日语",
      teachingNorms: legacyDraft.teachingNorms,
      versionBlueprints: legacyDraft.versionBlueprints
    };
    expect(parseSyllabusRevisionContent(revision)?.teachingNorms.learningDesign.courseMode).toBe("legacy-course");
    expect(parseSyllabusRevisionContent(null)).toBeNull();
  });
});
