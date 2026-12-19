import type { LearningDesignContract, TeachingNorms, VersionBlueprint } from "../../shared/syllabus-contracts.js";

/**
 * Contract 级确定性质量门（spec §8.1 / 计划 Task 5）：只做跨学科自洽检查，
 * 不识别 CFA/JLPT/Python 等学科名称，不维护学科词表。
 */

export interface LearningDesignGateInput {
  learningDesign: LearningDesignContract;
  teachingNorms: TeachingNorms;
  blueprints: VersionBlueprint[];
}

export type LearningDesignGateResult = { ok: true; issues: [] } | { ok: false; issues: string[] };

const isBlank = (value: string | undefined | null) => (value ?? "").trim() === "";

export function runLearningDesignQualityGate(input: LearningDesignGateInput): LearningDesignGateResult {
  const issues: string[] = [];
  const { learningDesign, teachingNorms, blueprints } = input;

  // 1. competencyGoal 非空且至少包含一个声明的可观察能力动词
  if (isBlank(learningDesign.competencyGoal)) {
    issues.push("competencyGoal 为空：必须给出可观察的能力目标");
  } else if (learningDesign.competencyVerbs.length === 0) {
    issues.push("competencyVerbs 为空：至少声明一个能力动词");
  } else if (!learningDesign.competencyVerbs.some((verb) => learningDesign.competencyGoal.includes(verb))) {
    issues.push(`competencyGoal 不含任何声明的能力动词（${learningDesign.competencyVerbs.join("/")}）`);
  }

  // 2. progression 每阶段都有目的和可观察证据
  learningDesign.progression.forEach((stage, index) => {
    if (isBlank(stage.stage)) issues.push(`progression[${index}].stage 为空`);
    if (isBlank(stage.purpose)) issues.push(`progression[${index}].purpose 为空`);
    if (stage.expectedEvidence.length === 0 || stage.expectedEvidence.every((evidence) => isBlank(evidence))) {
      issues.push(`progression[${index}].expectedEvidence 为空：每阶段必须声明可观察证据`);
    }
  });

  // 3. learningUnit / assessment / contentPolicy 字段完整性
  if (isBlank(learningDesign.learningUnit.label) || isBlank(learningDesign.learningUnit.rationale) || isBlank(learningDesign.learningUnit.expectedScope)) {
    issues.push("learningUnit 字段不完整（label/rationale/expectedScope 均必填）");
  }
  if (isBlank(learningDesign.assessment.purpose) || isBlank(learningDesign.assessment.relationshipPattern) || isBlank(learningDesign.assessment.feedbackMode)) {
    issues.push("assessment 字段不完整（purpose/relationshipPattern/feedbackMode 均必填）");
  }
  if (learningDesign.assessment.formats.length === 0) {
    issues.push("assessment.formats 为空：至少声明一种评估形态");
  }
  if (isBlank(learningDesign.grounding.authorityBoundary) || isBlank(learningDesign.grounding.freshnessRequirement)) {
    issues.push("grounding 字段不完整（authorityBoundary/freshnessRequirement 均必填）");
  }

  // 4. required/excluded 冲突
  for (const section of learningDesign.contentPolicy.requiredSections) {
    if (learningDesign.contentPolicy.excludedSections.includes(section)) {
      issues.push(`contentPolicy.requiredSections 与 excludedSections 冲突：${section}`);
    }
  }

  // 5. teachingNorms.requiredContentSections 必须由契约推导（spec §5.2：不得互相矛盾）
  const contractSections = new Set(learningDesign.contentPolicy.requiredSections);
  for (const section of teachingNorms.requiredContentSections) {
    if (!contractSections.has(section)) {
      issues.push(`teachingNorms.requiredContentSections 未出现在契约 contentPolicy.requiredSections：${section}`);
    }
  }

  // 6. blueprint 目标/范围在场（不重复生成教材正文）
  for (const blueprint of blueprints) {
    if (isBlank(blueprint.learningGoal) || isBlank(blueprint.scope)) {
      issues.push(`版本 ${blueprint.id} 的 learningGoal/scope 缺失：无法验证契约覆盖`);
    }
  }

  return issues.length === 0 ? { ok: true, issues: [] } : { ok: false, issues };
}

// ---- 语义审查 seam（spec §8.3）：仅声明接口，本切片不接入真实 AI ----

export interface LearningDesignReviewInput {
  learningDesign: LearningDesignContract;
  blueprints: VersionBlueprint[];
  content: unknown;
  questions: unknown;
}

export interface LearningDesignReviewResult {
  pass: boolean;
  issues: string[];
  suggestions: string[];
}

/** 可选语义审查器：确定性质量门通过后调用；不能修改内容，失败反馈给同一策略有限重试。 */
export interface LearningDesignReviewer {
  review(input: LearningDesignReviewInput): Promise<LearningDesignReviewResult>;
}
