import { describe, expect, it } from "vitest";
import { runLearningDesignQualityGate } from "../../src/modules/syllabus/learning-design-quality-gate.js";
import type { LearningDesignContract, TeachingNorms } from "../../src/shared/syllabus-contracts.js";
import type { VersionBlueprint } from "../../src/shared/syllabus-contracts.js";

export function makeContract(overrides: Partial<LearningDesignContract> = {}): LearningDesignContract {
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
    grounding: { userSources: [], authorityBoundary: "以学习者资料为准", freshnessRequirement: "无" },
    ...overrides
  };
}

export function makeNorms(contract: LearningDesignContract = makeContract()): TeachingNorms {
  return {
    languageStyle: "简体中文",
    learningDesign: contract,
    interactionRules: ["先讲概念再练习"],
    requiredContentSections: contract.contentPolicy.requiredSections
  };
}

export function makeBlueprint(overrides: Partial<VersionBlueprint> = {}): VersionBlueprint {
  return {
    id: "v1",
    title: "案例分析基础",
    introduction: "i",
    learningGoal: "能分析案例并解释判断依据",
    scope: "案例题组",
    estimatedStudyTime: "2 小时",
    boundaries: { professional: [], safety: [], copyright: [] },
    ...overrides
  };
}

describe("runLearningDesignQualityGate（Task 5：Contract 确定性检查，跨学科）", () => {
  it("自洽的通用契约 → ok（不识别学科名称）", () => {
    expect(runLearningDesignQualityGate({ learningDesign: makeContract(), teachingNorms: makeNorms(), blueprints: [makeBlueprint()] })).toEqual({
      ok: true,
      issues: []
    });
  });

  it("competencyGoal 为空或不含任何能力动词 → issue", () => {
    const noGoal = runLearningDesignQualityGate({
      learningDesign: makeContract({ competencyGoal: "" }),
      teachingNorms: makeNorms(),
      blueprints: [makeBlueprint()]
    });
    expect(noGoal.ok).toBe(false);
    if (!noGoal.ok) expect(noGoal.issues.join(";")).toContain("competencyGoal");

    const noVerb = runLearningDesignQualityGate({
      learningDesign: makeContract({ competencyGoal: "懂得很多道理", competencyVerbs: ["分析"] }),
      teachingNorms: makeNorms(),
      blueprints: [makeBlueprint()]
    });
    expect(noVerb.ok).toBe(false);
    if (!noVerb.ok) expect(noVerb.issues.join(";")).toContain("能力动词");
  });

  it("progression 阶段缺目的或证据 → issue；learningUnit/assessment/contentPolicy 字段缺失 → issue", () => {
    const incomplete = runLearningDesignQualityGate({
      learningDesign: makeContract({
        progression: [{ stage: "基础", purpose: "", expectedEvidence: [] }],
        assessment: { purpose: "p", formats: [], relationshipPattern: "activity-end", feedbackMode: "rule" }
      }),
      teachingNorms: makeNorms(),
      blueprints: [makeBlueprint()]
    });
    expect(incomplete.ok).toBe(false);
    if (!incomplete.ok) {
      expect(incomplete.issues.join(";")).toContain("expectedEvidence");
      expect(incomplete.issues.join(";")).toContain("formats");
    }
  });

  it("requiredSections 与 excludedSections 冲突 → 指名 issue", () => {
    const result = runLearningDesignQualityGate({
      learningDesign: makeContract({
        contentPolicy: { requiredSections: ["案例题组"], optionalSections: [], excludedSections: ["案例题组"], loadRules: [] }
      }),
      teachingNorms: makeNorms(),
      blueprints: [makeBlueprint()]
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues).toContain("contentPolicy.requiredSections 与 excludedSections 冲突：案例题组");
  });

  it("blueprint 学习目标/范围缺失 → issue", () => {
    const result = runLearningDesignQualityGate({
      learningDesign: makeContract(),
      teachingNorms: makeNorms(),
      blueprints: [makeBlueprint({ learningGoal: "" })]
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues.join(";")).toContain("v1");
  });

  it("teachingNorms.requiredContentSections 与契约 requiredSections 不一致 → issue", () => {
    const result = runLearningDesignQualityGate({
      learningDesign: makeContract(),
      teachingNorms: makeNorms(makeContract({ contentPolicy: { requiredSections: ["案例题组"], optionalSections: [], excludedSections: [], loadRules: [] } })),
      blueprints: [makeBlueprint()]
    });
    const diverged = runLearningDesignQualityGate({
      learningDesign: makeContract(),
      teachingNorms: { ...makeNorms(), requiredContentSections: ["代码块"] },
      blueprints: [makeBlueprint()]
    });
    expect(diverged.ok).toBe(false);
    if (!diverged.ok) expect(diverged.issues.join(";")).toContain("requiredContentSections");
    void result;
  });
});
